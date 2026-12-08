/**
 * Secure command dispatch for the existing companion bridge.
 * Status, pair, revoke, discovery, and assigned collection run here.
 * Assigned commands carry an empty payload. The server session chooses the retailer.
 * This module does not open tabs itself.
 */

import { acceptCompanionPairing, approvedAthenaOrigin, PRODUCTION_ATHENA_ORIGIN } from "./athenaOrigin";
import { acceptedCompanionLanguage } from "./copy";
import {
  activeCollectionFromSupervision,
  classifyCredentialProbe,
  classifyRetailerSource,
  commandFailure,
  COMPANION_PROTOCOL_VERSION,
  emptyStatusPermissions,
  interpretBindingResponse,
  envelopeIssues,
  isCredentialId,
  isPairingGeneration,
  plainPayload,
  recognizedCommand,
  registeredRetailerEntryUrl,
  safeRequestId,
  statusReport,
  unexpectedPayloadKey,
  uncheckedConnection,
  type BridgeCommand,
  type CommandErrorCode,
  type RegisteredRetailerId,
  type RetailerPermissionState,
} from "./commandProtocol";
import {
  authorizeRegisteredDiscovery,
  claimDiscoveryTurn,
  discoveryTurnHeld,
  localCredentialRemoval,
  parseDiscoveryRun,
  planDurableDiscovery,
  beginSessionRelease,
  releaseDiscoveryTurn,
  type DiscoveryOwner,
  type DiscoveryRunRecord,
  type RetailerOperationResult,
} from "./discoveryControl";
import { bumpCollectionEpoch, claimCollectionTurn, collectionEpoch, releaseCollectionTurn } from "./collectionAdmission";
import {
  connectionQuarantineRecord,
  credentialOverwritePlan,
  operationBlockedByQuarantine,
  quarantinedCredentialRecovery,
  readReleaseCancellation,
  releaseLocalDisposition,
  type ConnectionQuarantine,
} from "../../../../lib/monitor/companionLogout";

const ASSIGNED_COMMANDS = new Set<BridgeCommand>(["collect-assigned", "continue-assigned", "cancel-assigned"]);
const RETAILER_COMMANDS = new Set<BridgeCommand>(["open-registered-retailer", "discover-registered-retailer"]);

export type CompanionCommandDeps = {
  readCredential: () => Promise<{ token: string; athenaOrigin: string } | null>;
  rememberPairing: (paired: { token: string; athenaOrigin: string }, language: string | null) => Promise<void>;
  forgetPairing: () => Promise<void>;
  readSupervision: () => Promise<unknown>;
  /** Settles a confirmed terminal assignment before status reports collection. */
  reconcileTerminalSession?: (session: unknown) => Promise<void>;
  probeCredential: () => Promise<unknown>;
  /** Session plus bearer. Omitted only by tests that have not asked for workspace binding. */
  probeWorkspaceBinding?: () => Promise<unknown>;
  retailerPermission: (sourceId: string) => Promise<RetailerPermissionState>;
  rememberBoundCredential?: (credentialId: string | null) => Promise<void>;
  readBoundCredential?: () => Promise<string | null>;
  readPairingGeneration?: () => Promise<string | null>;
  rotatePairingGeneration?: () => Promise<string>;
  readDiscovery?: () => Promise<unknown>;
  writeDiscovery?: (record: DiscoveryRunRecord | null) => Promise<void>;
  runDiscovery?: (input: {
    command: "open-registered-retailer" | "discover-registered-retailer";
    requestId: string;
    sourceId: RegisteredRetailerId;
  }) => Promise<RetailerOperationResult>;
  runCollection?: (input: {
    command: "collect-assigned" | "continue-assigned";
    requestId: string;
    owner: "athena" | "popup";
    epoch: number;
    manualTabId: number | null;
  }) => Promise<Record<string, unknown>>;
  cancelCollection?: (requestId: string) => Promise<Record<string, unknown>>;
  focusOwnedRetailer?: (requestId: string) => Promise<Record<string, unknown>>;
  /** Bearer plus the current Athena session. The page does not receive the bearer. */
  releaseOnServer?: () => Promise<unknown>;
  /** Stops the owned collector without waiting for the retailer page. */
  haltCollector?: () => void;
  /** Durable local quarantine. Absent only in tests that do not exercise release failure. */
  readQuarantine?: () => Promise<ConnectionQuarantine | null>;
  writeQuarantine?: (record: ConnectionQuarantine | null) => Promise<void>;
  now?: () => number;
};

async function quarantineActive(deps: CompanionCommandDeps): Promise<boolean> {
  if (!deps.readQuarantine) return false;
  return operationBlockedByQuarantine(await deps.readQuarantine());
}

/** Trusted sender origin versus the origin stored with the credential. A page field is not consulted. */
function storedOriginMismatch(senderOrigin: string, credential: { athenaOrigin: string } | null): boolean {
  if (!credential) return false;
  const stored = approvedAthenaOrigin(credential.athenaOrigin);
  const sender = approvedAthenaOrigin(senderOrigin);
  return stored == null || sender == null || stored !== sender;
}

async function replacementBindingConfirmed(deps: CompanionCommandDeps): Promise<boolean> {
  try {
    const probe = await deps.probeCredential();
    if (!classifyCredentialProbe(probe).credentialAccepted) return false;
    if (!deps.probeWorkspaceBinding) return false;
    const binding = interpretBindingResponse(await deps.probeWorkspaceBinding());
    if (binding.workspaceBinding !== "bound" || !binding.credentialId) return false;
    await deps.rememberBoundCredential?.(binding.credentialId);
    return true;
  } catch {
    return false;
  }
}

function fail(requestId: string | null, command: BridgeCommand | null, code: CommandErrorCode): Record<string, unknown> {
  return commandFailure(requestId, command, code);
}

function payloadOf(message: unknown): { payload: Record<string, unknown> } | { code: "INVALID_PAYLOAD" | "UNEXPECTED_FIELD" } {
  if (!message || typeof message !== "object") return { code: "INVALID_PAYLOAD" };
  const payload = plainPayload((message as { payload?: unknown }).payload);
  if (!payload) return { code: "INVALID_PAYLOAD" };
  return { payload };
}

function retailerSource(payload: Record<string, unknown>): { sourceId: RegisteredRetailerId } | { code: CommandErrorCode } {
  if (unexpectedPayloadKey(payload, ["sourceId"])) return { code: "UNEXPECTED_FIELD" };
  const sourceClass = classifyRetailerSource(payload.sourceId);
  if (sourceClass === "server-only") return { code: "UNSUPPORTED_RETAILER" };
  if (sourceClass !== "registered" || typeof payload.sourceId !== "string") return { code: "INVALID_PAYLOAD" };
  const entry = registeredRetailerEntryUrl(payload.sourceId);
  if (!entry) return { code: "UNSUPPORTED_RETAILER" };
  return { sourceId: payload.sourceId as RegisteredRetailerId };
}

async function retailerCommand(
  command: "open-registered-retailer" | "discover-registered-retailer",
  requestId: string,
  payload: Record<string, unknown>,
  deps: CompanionCommandDeps,
  owner: DiscoveryOwner,
  senderOrigin: string,
): Promise<Record<string, unknown>> {
  const source = retailerSource(payload);
  if ("code" in source) return fail(requestId, command, source.code);
  if (!claimDiscoveryTurn()) return fail(requestId, command, "DISCOVERY_ACTIVE");
  let wrote = false;
  try {
    if (storedOriginMismatch(senderOrigin, await deps.readCredential())) return fail(requestId, command, "ACCOUNT_MISMATCH");
    if (await quarantineActive(deps)) return fail(requestId, command, "CREDENTIAL_QUARANTINED");
    const credential = await deps.readCredential();
    const probe = credential ? await deps.probeCredential() : { ok: false, error: { code: "CREDENTIAL_REQUIRED" } };
    let binding: unknown = { ok: false, error: { code: "UNAVAILABLE" } };
    if (credential && deps.probeWorkspaceBinding && classifyCredentialProbe(probe).credentialAccepted) {
      try {
        binding = await deps.probeWorkspaceBinding();
      } catch {
        binding = { ok: false, error: { code: "REQUEST_NETWORK" } };
      }
    }
    const permission = await deps.retailerPermission(source.sourceId);
    const authorized = authorizeRegisteredDiscovery({
      credentialPresent: credential != null,
      probe,
      binding,
      permission,
      activeCollection: (await activeCollection(deps)).known,
    });
    if (!authorized.ok) return fail(requestId, command, authorized.code);
    if (interpretBindingResponse(binding).workspaceBinding === "bound" && interpretBindingResponse(binding).credentialId) {
      await deps.rememberBoundCredential?.(interpretBindingResponse(binding).credentialId);
    }
    const plan = planDurableDiscovery({
      existing: deps.readDiscovery ? await deps.readDiscovery() : null,
      requestId,
      sourceId: source.sourceId,
      owner,
      nowMs: deps.now?.() ?? Date.now(),
    });
    if (plan.action === "reject") return fail(requestId, command, plan.code);
    if (deps.writeDiscovery) {
      await deps.writeDiscovery(plan.record);
      wrote = true;
    }
    if (!deps.runDiscovery) return fail(requestId, command, "UNAVAILABLE");
    const outcome = await deps.runDiscovery({ command, requestId, sourceId: source.sourceId });
    if (!outcome.ok) return fail(requestId, command, outcome.code);
    return {
      protocol: COMPANION_PROTOCOL_VERSION,
      requestId,
      command,
      ok: true,
      opened: true,
      synchronized: outcome.synchronized,
      categoryCount: outcome.categoryCount,
    };
  } finally {
    if (wrote && deps.writeDiscovery) await deps.writeDiscovery(null).catch(() => undefined);
    releaseDiscoveryTurn();
  }
}

export async function dispatchCompanionCommand(input: {
  message: unknown;
  senderOrigin: string | null;
  deps: CompanionCommandDeps;
}): Promise<Record<string, unknown>> {
  const requestId = input.message && typeof input.message === "object" ? safeRequestId((input.message as { requestId?: unknown }).requestId) : null;
  const sender = typeof input.senderOrigin === "string" ? approvedAthenaOrigin(input.senderOrigin) : null;
  if (!sender) return fail(requestId, null, "FOREIGN_ORIGIN");

  const envelope = envelopeIssues(input.message);
  if (envelope) return fail(envelope.requestId, envelope.command, envelope.code);

  const command = recognizedCommand((input.message as { command?: unknown }).command);
  if (!command || !requestId) return fail(requestId, command, "INVALID_REQUEST");
  const parsed = payloadOf(input.message);
  if ("code" in parsed) return fail(requestId, command, parsed.code);

  if (command === "status") return statusCommand(requestId, parsed.payload, sender, input.deps);
  if (command === "pair") return pairCommand(requestId, parsed.payload, sender, input.deps);
  if (command === "revoke") return revokeCommand(requestId, parsed.payload, sender, input.deps);
  if (command === "release-connection") return releaseCommand(requestId, parsed.payload, sender, input.deps);
  if (RETAILER_COMMANDS.has(command) && (command === "open-registered-retailer" || command === "discover-registered-retailer")) {
    return retailerCommand(command, requestId, parsed.payload, input.deps, "athena", sender);
  }
  if (command === "focus-owned-retailer") {
    if (unexpectedPayloadKey(parsed.payload, [])) return fail(requestId, command, "UNEXPECTED_FIELD");
    if (storedOriginMismatch(sender, await input.deps.readCredential())) return fail(requestId, command, "ACCOUNT_MISMATCH");
    if (!input.deps.focusOwnedRetailer) return fail(requestId, command, "UNAVAILABLE");
    return input.deps.focusOwnedRetailer(requestId);
  }
  if (ASSIGNED_COMMANDS.has(command)) {
    return assignedCommand(command, requestId, parsed.payload, input.deps, "athena", null, sender);
  }
  return fail(requestId, null, "UNKNOWN_COMMAND");
}

async function assignedCommand(
  command: BridgeCommand,
  requestId: string,
  payload: Record<string, unknown>,
  deps: CompanionCommandDeps,
  owner: "athena" | "popup",
  manualTabId: number | null,
  senderOrigin: string,
): Promise<Record<string, unknown>> {
  if (unexpectedPayloadKey(payload, [])) return fail(requestId, command, "UNEXPECTED_FIELD");
  if (storedOriginMismatch(senderOrigin, await deps.readCredential())) return fail(requestId, command, "ACCOUNT_MISMATCH");
  if (command === "cancel-assigned") {
    bumpCollectionEpoch();
    if (!deps.cancelCollection) return fail(requestId, command, "UNAVAILABLE");
    return deps.cancelCollection(requestId);
  }
  if (command !== "collect-assigned" && command !== "continue-assigned") return fail(requestId, command, "UNKNOWN_COMMAND");
  if (!claimCollectionTurn()) return fail(requestId, command, "COLLECTION_ACTIVE");
  try {
    if (await quarantineActive(deps)) return fail(requestId, command, "CREDENTIAL_QUARANTINED");
    if (!deps.runCollection) return fail(requestId, command, "UNAVAILABLE");
    return await deps.runCollection({ command, requestId, owner, epoch: collectionEpoch(), manualTabId });
  } finally {
    releaseCollectionTurn();
  }
}

export async function dispatchPopupCollection(input: {
  requestId: string;
  command: unknown;
  tabId: unknown;
  deps: CompanionCommandDeps;
}): Promise<Record<string, unknown>> {
  const requestId = safeRequestId(input.requestId);
  const command = recognizedCommand(input.command);
  if (!requestId || (command !== "collect-assigned" && command !== "continue-assigned" && command !== "cancel-assigned")) {
    return fail(requestId, command, "INVALID_REQUEST");
  }
  const manualTabId = typeof input.tabId === "number" && Number.isInteger(input.tabId) && input.tabId >= 0 ? input.tabId : null;
  const credential = await input.deps.readCredential();
  return assignedCommand(command, requestId, {}, input.deps, "popup", manualTabId, credential?.athenaOrigin ?? PRODUCTION_ATHENA_ORIGIN);
}

async function statusCommand(
  requestId: string,
  payload: Record<string, unknown>,
  senderOrigin: string,
  deps: CompanionCommandDeps,
): Promise<Record<string, unknown>> {
  if (unexpectedPayloadKey(payload, ["checkConnection"])) return fail(requestId, "status", "UNEXPECTED_FIELD");
  if ("checkConnection" in payload && typeof payload.checkConnection !== "boolean") return fail(requestId, "status", "INVALID_PAYLOAD");
  const checkConnection = payload.checkConnection === true;
  const credential = await deps.readCredential();
  const credentialPresent = credential != null;
  const mismatch = storedOriginMismatch(senderOrigin, credential);
  const quarantined = mismatch ? false : await quarantineActive(deps);
  let connection = uncheckedConnection();
  let sessionResponse: unknown = null;
  let connectionRecovery: "renew" | null = null;
  if (mismatch) {
    connection = { checked: true, state: "unavailable", credentialAccepted: false, workspaceBinding: "mismatch" };
  } else if (quarantined && credentialPresent) {
    connection = { checked: true, state: "unavailable", credentialAccepted: false, workspaceBinding: "unverified" };
    connectionRecovery = "renew";
  } else if (checkConnection && !credentialPresent) {
    connection = { checked: false, state: "absent", credentialAccepted: false, workspaceBinding: "unverified" };
  } else if (checkConnection) {
    sessionResponse = await deps.probeCredential();
    const classified = classifyCredentialProbe(sessionResponse);
    connection = { checked: true, ...classified, workspaceBinding: "unverified" };
  }
  if (sessionResponse && deps.reconcileTerminalSession) {
    await deps.reconcileTerminalSession(sessionResponse);
  }
  let bindingCredentialId: string | null = null;
  if (!mismatch && !quarantined && checkConnection && connection.state === "accepted" && deps.probeWorkspaceBinding) {
    try {
      const interpreted = interpretBindingResponse(await deps.probeWorkspaceBinding());
      if (interpreted.connectionState) {
        connection = {
          checked: true,
          state: interpreted.connectionState,
          credentialAccepted: false,
          workspaceBinding: "unverified",
        };
      } else {
        connection = { ...connection, workspaceBinding: interpreted.workspaceBinding };
        bindingCredentialId = interpreted.credentialId;
        if (interpreted.credentialId) await deps.rememberBoundCredential?.(interpreted.credentialId);
      }
    } catch {
      connection = { ...connection, workspaceBinding: "unavailable" };
    }
  }
  const permissions = emptyStatusPermissions();
  for (const sourceId of Object.keys(permissions) as RegisteredRetailerId[]) {
    permissions[sourceId] = await deps.retailerPermission(sourceId);
  }
  const discovery = deps.readDiscovery ? parseDiscoveryRun(await deps.readDiscovery()) : null;
  const report = statusReport({
    credentialPresent,
    connection,
    retailerPermissions: permissions,
    activeCollection: activeCollectionFromSupervision(await deps.readSupervision()),
    activeDiscovery: discoveryTurnHeld() || discovery != null,
    bindingCredentialId,
    connectionRecovery,
  });
  return {
    protocol: COMPANION_PROTOCOL_VERSION,
    requestId,
    command: "status",
    ok: true,
    status: report,
  };
}

async function pairCommand(
  requestId: string,
  payload: Record<string, unknown>,
  senderOrigin: string,
  deps: CompanionCommandDeps,
): Promise<Record<string, unknown>> {
  if (unexpectedPayloadKey(payload, ["token", "language", "replace"])) return fail(requestId, "pair", "UNEXPECTED_FIELD");
  if ("language" in payload && acceptedCompanionLanguage(payload.language) == null) return fail(requestId, "pair", "INVALID_PAYLOAD");
  if ("replace" in payload && payload.replace !== true) return fail(requestId, "pair", "INVALID_PAYLOAD");
  if ((await activeCollection(deps)).known) return fail(requestId, "pair", "COLLECTION_ACTIVE");
  const paired = acceptCompanionPairing({ senderUrl: senderOrigin, token: payload.token, athenaOrigin: senderOrigin });
  if (!paired || !/^amc_[A-Za-z0-9_-]{40,80}$/.test(paired.token)) return fail(requestId, "pair", "INVALID_PAYLOAD");
  const stored = await deps.readCredential();
  const explicitReplace = payload.replace === true;
  const replacement = credentialOverwritePlan({
    stored: stored != null,
    sameToken: stored?.token === paired.token,
    explicitReplace,
    activeCollection: false,
  });
  const recovery = quarantinedCredentialRecovery({
    quarantined: await quarantineActive(deps),
    explicitReplace,
  });
  if (recovery === "blocked") return fail(requestId, "pair", "CREDENTIAL_QUARANTINED");
  if (replacement === "refuse") return fail(requestId, "pair", "CREDENTIAL_MISMATCH");
  if (recovery === "recover" && stored?.token === paired.token) return fail(requestId, "pair", "CREDENTIAL_QUARANTINED");
  const language = "language" in payload ? acceptedCompanionLanguage(payload.language) : null;
  if (replacement === "keep" && recovery !== "recover") {
    return {
      protocol: COMPANION_PROTOCOL_VERSION,
      requestId,
      command: "pair",
      ok: true,
      credentialPresent: true,
      connection: uncheckedConnection(),
    };
  }
  await deps.rememberPairing(paired, language);
  if (recovery === "recover") {
    const confirmed = await replacementBindingConfirmed(deps);
    if (!confirmed) {
      if (stored) await deps.rememberPairing(stored, language).catch(() => undefined);
      else await deps.forgetPairing().catch(() => undefined);
      return fail(requestId, "pair", "UNAVAILABLE");
    }
    await deps.writeQuarantine?.(null);
  }
  const pairingGeneration = deps.rotatePairingGeneration ? await deps.rotatePairingGeneration() : null;
  return {
    protocol: COMPANION_PROTOCOL_VERSION,
    requestId,
    command: "pair",
    ok: true,
    credentialPresent: true,
    connection: uncheckedConnection(),
    ...(pairingGeneration ? { pairingGeneration } : {}),
  };
}

async function activeCollection(deps: CompanionCommandDeps) {
  return activeCollectionFromSupervision(await deps.readSupervision());
}

function releaseErrorCode(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const error = (value as { error?: { code?: unknown } }).error;
  return typeof error?.code === "string" ? error.code : null;
}

async function releaseCommand(
  requestId: string,
  payload: Record<string, unknown>,
  senderOrigin: string,
  deps: CompanionCommandDeps,
): Promise<Record<string, unknown>> {
  if (unexpectedPayloadKey(payload, [])) return fail(requestId, "release-connection", "UNEXPECTED_FIELD");
  if (storedOriginMismatch(senderOrigin, await deps.readCredential())) {
    return {
      protocol: COMPANION_PROTOCOL_VERSION,
      requestId,
      command: "release-connection",
      ok: false,
      revoked: false,
      localRemoved: false,
      stopped: false,
      quarantined: false,
      cancellation: "none",
      error: { code: "ACCOUNT_MISMATCH" },
    };
  }
  beginSessionRelease();
  bumpCollectionEpoch();
  if (deps.cancelCollection) await deps.cancelCollection(requestId);
  if (deps.writeDiscovery) await deps.writeDiscovery(null);
  deps.haltCollector?.();
  const credential = await deps.readCredential();
  if (!credential) {
    return {
      protocol: COMPANION_PROTOCOL_VERSION,
      requestId,
      command: "release-connection",
      ok: true,
      revoked: false,
      localRemoved: false,
      stopped: true,
      quarantined: false,
      cancellation: "none",
    };
  }
  let response: unknown;
  if (!deps.releaseOnServer) {
    response = { ok: false, error: { code: "UNAVAILABLE" } };
  } else {
    try {
      response = await deps.releaseOnServer();
    } catch {
      response = { ok: false, error: { code: "REQUEST_NETWORK" } };
    }
  }
  const record = response && typeof response === "object" ? (response as Record<string, unknown>) : {};
  const code = releaseErrorCode(record);
  const serverRevoked = record.revoked === true && record.ok !== false;
  const alreadyRevoked = record.alreadyRevoked === true || code === "CREDENTIAL_REVOKED";
  const ownershipRejected = code === "ACCOUNT_MISMATCH";
  const disposition = releaseLocalDisposition({
    credentialPresent: true,
    serverRevoked,
    alreadyRevoked,
    ownershipRejected,
  });
  let localRemoved = false;
  let quarantined = false;
  if (disposition === "remove") {
    try {
      await deps.forgetPairing();
      await deps.rememberBoundCredential?.(null);
      await deps.writeQuarantine?.(null);
      localRemoved = true;
    } catch {
      localRemoved = false;
    }
  } else if (disposition === "quarantine") {
    const recordToStore = connectionQuarantineRecord({
      athenaOrigin: credential.athenaOrigin,
      credentialId: (await deps.readBoundCredential?.()) ?? null,
      quarantinedAt: new Date(deps.now?.() ?? Date.now()).toISOString(),
    });
    if (recordToStore && deps.writeQuarantine) {
      try {
        await deps.writeQuarantine(recordToStore);
        quarantined = true;
      } catch {
        quarantined = false;
      }
    }
  }
  const revoked = serverRevoked || alreadyRevoked;
  const confirmed = revoked && localRemoved;
  const errorCode = confirmed ? null : code === "CREDENTIAL_REVOKED" || !code ? "UNAVAILABLE" : code;
  return {
    protocol: COMPANION_PROTOCOL_VERSION,
    requestId,
    command: "release-connection",
    ok: confirmed,
    revoked,
    localRemoved,
    stopped: true,
    quarantined,
    cancellation: readReleaseCancellation(record.cancellation),
    ...(errorCode ? { error: { code: errorCode } } : {}),
  };
}

async function revokeCommand(
  requestId: string,
  payload: Record<string, unknown>,
  senderOrigin: string,
  deps: CompanionCommandDeps,
): Promise<Record<string, unknown>> {
  if (unexpectedPayloadKey(payload, ["credentialId", "pairingGeneration"])) return fail(requestId, "revoke", "UNEXPECTED_FIELD");
  if ("credentialId" in payload && !isCredentialId(payload.credentialId)) return fail(requestId, "revoke", "INVALID_PAYLOAD");
  if ("pairingGeneration" in payload && !isPairingGeneration(payload.pairingGeneration)) return fail(requestId, "revoke", "INVALID_PAYLOAD");
  if (storedOriginMismatch(senderOrigin, await deps.readCredential())) return fail(requestId, "revoke", "ACCOUNT_MISMATCH");
  if ((await activeCollection(deps)).known) return fail(requestId, "revoke", "COLLECTION_ACTIVE");
  const requestedId = isCredentialId(payload.credentialId) ? payload.credentialId : null;
  const requestedGeneration = isPairingGeneration(payload.pairingGeneration) ? payload.pairingGeneration : null;
  if (!requestedId && !requestedGeneration) return fail(requestId, "revoke", "INVALID_PAYLOAD");
  const removal = localCredentialRemoval({
    serverConfirmed: requestedGeneration == null,
    requestedId,
    storedId: (await deps.readBoundCredential?.()) ?? null,
    requestedGeneration,
    storedGeneration: (await deps.readPairingGeneration?.()) ?? null,
  });
  if (removal.action !== "remove") return fail(requestId, "revoke", "CREDENTIAL_MISMATCH");
  await deps.forgetPairing();
  await deps.rememberBoundCredential?.(null);
  return {
    protocol: COMPANION_PROTOCOL_VERSION,
    requestId,
    command: "revoke",
    ok: true,
    credentialPresent: false,
  };
}

export async function dispatchExtensionDiscovery(input: {
  requestId: string;
  sourceId: unknown;
  deps: CompanionCommandDeps;
}): Promise<Record<string, unknown>> {
  const requestId = safeRequestId(input.requestId);
  if (!requestId) return fail(null, "discover-registered-retailer", "INVALID_REQUEST");
  const credential = await input.deps.readCredential();
  return retailerCommand(
    "discover-registered-retailer",
    requestId,
    { sourceId: input.sourceId },
    input.deps,
    "popup",
    credential?.athenaOrigin ?? PRODUCTION_ATHENA_ORIGIN,
  );
}
