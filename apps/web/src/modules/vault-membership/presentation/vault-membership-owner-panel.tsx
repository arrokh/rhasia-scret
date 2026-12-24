"use client";

import { useEffect, useState } from "react";
import { useForm } from "@tanstack/react-form";
import { useTranslations } from "next-intl";
import {
  Check,
  ChevronDown,
  Clipboard,
  ClipboardX,
  Mail,
  MailPlus,
  RefreshCw,
  ScrollText,
  Settings2,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { browserClipboard } from "@/shared/infrastructure/browser-platform-ports";
import { captureAnalyticsEvent } from "@/shared/infrastructure/browser-analytics";
import { ANALYTICS_EVENTS } from "@/shared/infrastructure/browser-analytics-config";
import { StatusBanner } from "@/shared/presentation/app-ui";
import { ContextualHelpButton } from "@/shared/presentation/contextual-help";
import { ConfirmationDialog } from "@/shared/presentation/confirmation-dialog";
import { FormFieldError } from "@/shared/presentation/form-field-error";
import { FormLoadingPlaceholder, SectionLoadingPlaceholder } from "@/shared/presentation/loading-placeholder";
import type {
  EffectiveSharedVaultAccountPermissions,
  SharedVaultAccountPermissions,
} from "@rhasia-scret/client-vault-core";
import { openInvitationEmailComposer } from "../infrastructure/browser-invitation-email";
import { createSharedVaultInvitation } from "../infrastructure/browser-shared-vault-invitation";
import type { BrowserVaultParticipant } from "../infrastructure/browser-vault-participant-client";
import {
  useDeleteVaultParticipantMutation,
  useUpdateVaultDefaultAccountPermissionsMutation,
  useUpdateVaultMemberAccountPermissionOverridesMutation,
  useVaultDefaultAccountPermissionsQuery,
  useVaultParticipantsQuery,
} from "./hooks/use-vault-participants";

type MembershipVault = { id: string; key: Uint8Array; keyVersion: number };

function currentInvitationTime(): number {
  return Date.now();
}

function normalizedInvitationEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isExpiredInvitation(participant: BrowserVaultParticipant, now: number): boolean {
  if (participant.kind !== "INVITATION") return false;
  if (participant.invitationState === "EXPIRED") return true;
  if (participant.invitationState !== "PENDING" || !participant.expiresAt) return false;
  const expiry = Date.parse(participant.expiresAt);
  return Number.isFinite(expiry) && expiry <= now;
}

export function VaultMembershipDefaults({
  vaultId,
  initial,
  readOnlyPreview = false,
}: {
  vaultId: string;
  initial?: { permissions: SharedVaultAccountPermissions; revision: number };
  readOnlyPreview?: boolean;
}) {
  const t = useTranslations("VaultManagement.permissions");
  const defaults = useVaultDefaultAccountPermissionsQuery(vaultId, !initial);
  const state =
    initial ??
    (defaults.data?.vaultDefaultAccountPermissions
      ? {
          permissions: defaults.data.vaultDefaultAccountPermissions,
          revision: defaults.data.vaultDefaultAccountPermissionsRevision,
        }
      : undefined);
  if (defaults.isPending && !initial) return <FormLoadingPlaceholder />;
  if (defaults.isError && !initial)
    return (
      <StatusBanner tone="danger" role="alert">
        {t("loadingError")}
      </StatusBanner>
    );
  return state ? (
    <VaultDefaultPermissionsForm
      key={state.revision}
      vaultId={vaultId}
      permissions={state.permissions}
      revision={state.revision}
      readOnlyPreview={readOnlyPreview}
    />
  ) : null;
}

export function VaultMembershipOwnerPanel({
  vault,
  active,
  onAudit,
  onWorkspaceRefresh,
}: {
  vault: MembershipVault;
  active: boolean;
  onAudit: (participant: BrowserVaultParticipant) => void;
  onWorkspaceRefresh?: () => Promise<void>;
}) {
  const participants = useVaultParticipantsQuery(vault.id, active);
  const participantItems = participants.data?.pages.flatMap((page) => page.participants) ?? [];
  return (
    <InvitationPanel
      vault={vault}
      participants={participantItems}
      loading={participants.isPending}
      loadingMore={participants.isFetchingNextPage}
      failed={participants.isError}
      hasMore={participants.hasNextPage}
      onLoadMore={() => void participants.fetchNextPage()}
      onCreated={() => void participants.refetch()}
      onAudit={onAudit}
      onWorkspaceRefresh={onWorkspaceRefresh}
    />
  );
}

/** Read-only, client-side presentation harness for synthetic landing previews. */
export function VaultMembershipOwnerPanelPreview({
  vaultId,
  vaultKey,
  vaultKeyVersion,
  participants,
  initialEmail,
  configureParticipantKey,
}: {
  vaultId: string;
  vaultKey: Uint8Array;
  vaultKeyVersion: number;
  participants: BrowserVaultParticipant[];
  initialEmail?: string;
  configureParticipantKey?: string;
}) {
  return (
    <InvitationPanel
      vault={{ id: vaultId, key: vaultKey, keyVersion: vaultKeyVersion }}
      participants={participants}
      loading={false}
      loadingMore={false}
      failed={false}
      hasMore={false}
      onLoadMore={() => undefined}
      onCreated={() => undefined}
      onAudit={() => undefined}
      initialEmail={initialEmail}
      configureParticipantKey={configureParticipantKey}
      readOnlyPreview
    />
  );
}

export function VaultMemberPermissionNotice({ effective }: { effective: EffectiveSharedVaultAccountPermissions }) {
  const t = useTranslations("VaultManagement.permissions");
  return (
    <StatusBanner tone="info" title={t("yourTitle")}>
      <span>{t("yourDescription")}</span>
      <span className="mt-2 block">
        <PermissionSummary permissions={effective.permissions} />
      </span>
    </StatusBanner>
  );
}

function VaultDefaultPermissionsForm({
  vaultId,
  permissions,
  revision,
  readOnlyPreview = false,
}: {
  vaultId: string;
  permissions: SharedVaultAccountPermissions;
  revision: number;
  readOnlyPreview?: boolean;
}) {
  const t = useTranslations("VaultManagement.permissions");
  const mutation = useUpdateVaultDefaultAccountPermissionsMutation(vaultId);
  const [status, setStatus] = useState<"saved" | "error" | null>(null);
  const [expanded, setExpanded] = useState(() => Object.values(permissions).some(Boolean));
  const form = useForm({
    defaultValues: { ...permissions },
    onSubmit: async ({ value }) => {
      if (readOnlyPreview) return;
      setStatus(null);
      try {
        await mutation.mutateAsync({ expectedRevision: revision, permissions: value });
        captureAnalyticsEvent(ANALYTICS_EVENTS.sharedVaultDefaultPermissionsUpdated);
        setStatus("saved");
      } catch {
        captureAnalyticsEvent(ANALYTICS_EVENTS.sharedVaultOperationFailed, {
          operation: "update_default_permissions",
          failure_code: "unknown",
        });
        setStatus("error");
      }
    },
  });
  return (
    <form
      noValidate
      className="rounded-md border bg-muted/30"
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        void form.handleSubmit();
      }}
    >
      <Collapsible open={expanded} onOpenChange={setExpanded}>
        <div className="flex items-start gap-2 pr-3">
          <CollapsibleTrigger asChild>
            <Button
              variant="ghost"
              className="h-auto min-h-12 flex-1 items-start justify-between gap-3 rounded-b-none p-4 text-left whitespace-normal"
              type="button"
            >
              <span>
                <span className="block font-bold text-foreground">{t("defaultsTitle")}</span>
                <span className="mt-1 block text-sm font-normal text-muted-foreground">{t("defaultsDescription")}</span>
              </span>
              <ChevronDown
                className={`mt-0.5 size-5 shrink-0 text-muted-foreground transition-transform ${expanded ? "rotate-180" : ""}`}
                aria-hidden="true"
              />
            </Button>
          </CollapsibleTrigger>
          <div className="pt-4">
            <ContextualHelpButton topic="sharedVaultPermissions" />
          </div>
        </div>
        <CollapsibleContent>
          <div className="grid gap-3 border-t p-4">
            <div className="grid gap-3 sm:grid-cols-3">
              {permissionFields.map(({ name, label, description }) => (
                <form.Field key={name} name={name}>
                  {(field) => (
                    <label
                      className="grid grid-cols-[auto_1fr] items-start gap-2 rounded-md bg-card p-3"
                      htmlFor={`vault-default-${name}`}
                    >
                      <Checkbox
                        id={`vault-default-${name}`}
                        checked={field.state.value}
                        onCheckedChange={(checked) => field.handleChange(checked === true)}
                        aria-describedby={`vault-default-${name}-description`}
                      />
                      <span>
                        <span className="block text-sm font-bold">{t(label)}</span>
                        <span
                          id={`vault-default-${name}-description`}
                          className="mt-1 block text-xs leading-4 text-muted-foreground"
                        >
                          {t(description)}
                        </span>
                      </span>
                    </label>
                  )}
                </form.Field>
              ))}
            </div>
            <Button
              className="justify-self-end"
              type="submit"
              disabled={mutation.isPending}
              aria-busy={mutation.isPending}
            >
              {mutation.isPending ? t("saving") : t("saveDefaults")}
            </Button>
            {status && (
              <StatusBanner
                tone={status === "saved" ? "success" : "danger"}
                role={status === "saved" ? "status" : "alert"}
              >
                {t(status)}
              </StatusBanner>
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </form>
  );
}

function MemberPermissionsDialog({
  vaultId,
  participant,
  onClose,
  readOnlyPreview = false,
}: {
  vaultId: string;
  participant: BrowserVaultParticipant;
  onClose: () => void;
  readOnlyPreview?: boolean;
}) {
  const t = useTranslations("VaultManagement.permissions");
  const tCommon = useTranslations("Common");
  const mutation = useUpdateVaultMemberAccountPermissionOverridesMutation(vaultId);
  const [status, setStatus] = useState<"error" | null>(null);
  const overrides = participant.permissionOverrides;
  const effective = participant.effectiveAccountPermissions;
  const revision = participant.permissionsRevision;
  const form = useForm({
    defaultValues: {
      canAddAccounts: overrideChoice(overrides?.canAddAccounts ?? null),
      canEditAccounts: overrideChoice(overrides?.canEditAccounts ?? null),
      canDeleteAccounts: overrideChoice(overrides?.canDeleteAccounts ?? null),
    },
    onSubmit: async ({ value }) => {
      if (readOnlyPreview) return;
      if (!participant.userId || !revision) return;
      setStatus(null);
      try {
        await mutation.mutateAsync({
          memberUserId: participant.userId,
          expectedRevision: revision,
          overrides: {
            canAddAccounts: overrideValue(value.canAddAccounts),
            canEditAccounts: overrideValue(value.canEditAccounts),
            canDeleteAccounts: overrideValue(value.canDeleteAccounts),
          },
        });
        captureAnalyticsEvent(ANALYTICS_EVENTS.sharedVaultMemberPermissionsUpdated);
        onClose();
      } catch {
        captureAnalyticsEvent(ANALYTICS_EVENTS.sharedVaultOperationFailed, {
          operation: "update_permissions",
          failure_code: "unknown",
        });
        setStatus("error");
      }
    },
  });
  if (!participant.userId || !overrides || !effective || !revision) return null;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) onClose();
      }}
    >
      <DialogContent className="max-w-lg" closeLabel={tCommon("close")}>
        <DialogHeader>
          <DialogTitle>{t("memberTitle")}</DialogTitle>
          <DialogDescription>{t("memberDescription", { email: participant.email })}</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
            void form.handleSubmit();
          }}
        >
          {permissionFields.map(({ name, label, impact }) => (
            <form.Field key={name} name={name}>
              {(field) => (
                <div className="grid gap-2">
                  <Label htmlFor={`member-permission-${name}`}>{t(label)}</Label>
                  <NativeSelect
                    id={`member-permission-${name}`}
                    value={field.state.value}
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      if (!isOverrideChoice(value)) return;
                      field.handleChange(value);
                    }}
                    aria-describedby={`member-permission-${name}-description`}
                  >
                    <option value="INHERIT">{t("inherit")}</option>
                    <option value="ALLOW">{t("allow")}</option>
                    <option value="DENY">{t("deny")}</option>
                  </NativeSelect>
                  <p id={`member-permission-${name}-description`} className="text-xs leading-4 text-muted-foreground">
                    {t(impact)}{" "}
                    {t("current", {
                      value: effective.permissions[name] ? t("allowed") : t("denied"),
                      source: t(effective.sources[name] === "MEMBER" ? "memberSource" : "vaultSource"),
                    })}
                  </p>
                </div>
              )}
            </form.Field>
          ))}
          {status && (
            <StatusBanner tone="danger" role="alert">
              {t(status)}
            </StatusBanner>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={mutation.isPending}>
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={mutation.isPending} aria-busy={mutation.isPending}>
              {mutation.isPending ? t("saving") : t("saveMember")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PermissionSummary({ permissions }: { permissions: SharedVaultAccountPermissions }) {
  const t = useTranslations("VaultManagement.permissions");
  const allowed = permissionFields.filter(({ name }) => permissions[name]).map(({ summary }) => t(summary));
  return <>{allowed.length ? allowed.join(", ") : t("viewOnly")}</>;
}

type PermissionField = keyof SharedVaultAccountPermissions;
type OverrideChoice = "INHERIT" | "ALLOW" | "DENY";
const permissionFields = [
  {
    name: "canAddAccounts",
    label: "addLabel",
    description: "addDescription",
    impact: "addImpact",
    summary: "addSummary",
  },
  {
    name: "canEditAccounts",
    label: "editLabel",
    description: "editDescription",
    impact: "editImpact",
    summary: "editSummary",
  },
  {
    name: "canDeleteAccounts",
    label: "deleteLabel",
    description: "deleteDescription",
    impact: "deleteImpact",
    summary: "deleteSummary",
  },
] as const satisfies ReadonlyArray<{
  name: PermissionField;
  label: string;
  description: string;
  impact: string;
  summary: string;
}>;
function isOverrideChoice(value: string): value is OverrideChoice {
  return value === "INHERIT" || value === "ALLOW" || value === "DENY";
}

function overrideChoice(value: boolean | null): OverrideChoice {
  return value === null ? "INHERIT" : value ? "ALLOW" : "DENY";
}
function overrideValue(value: OverrideChoice): boolean | null {
  return value === "INHERIT" ? null : value === "ALLOW";
}

function secureInvitationLink(secret: string): string {
  return `${window.location.origin}/vaults/invitations/redeem#${secret}`;
}

function InvitationPanel({
  vault,
  participants,
  loading,
  loadingMore,
  failed,
  hasMore,
  onLoadMore,
  onCreated,
  onAudit,
  onWorkspaceRefresh,
  initialEmail,
  configureParticipantKey,
  readOnlyPreview = false,
}: {
  vault: MembershipVault;
  participants: BrowserVaultParticipant[];
  loading: boolean;
  loadingMore: boolean;
  failed: boolean;
  hasMore: boolean;
  onLoadMore: () => void;
  onCreated: () => void;
  onAudit: (participant: BrowserVaultParticipant) => void;
  onWorkspaceRefresh?: () => Promise<void>;
  initialEmail?: string;
  configureParticipantKey?: string;
  readOnlyPreview?: boolean;
}) {
  const t = useTranslations("VaultManagement.invitations");
  const [now, setNow] = useState(0);
  const [participantToDelete, setParticipantToDelete] = useState<BrowserVaultParticipant | null>(null);
  const [participantToConfigure, setParticipantToConfigure] = useState<BrowserVaultParticipant | null>(
    () => participants.find(({ key }) => key === configureParticipantKey) ?? null,
  );
  const [pendingLinks, setPendingLinks] = useState<Record<string, string>>({});
  const [createdInvitations, setCreatedInvitations] = useState<
    Array<{ id: string; email: string; expiresAt: string; replacesInvitationId?: string }>
  >([]);
  const [copiedInvitationId, setCopiedInvitationId] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<"failed" | "unavailable" | null>(null);
  const [reinvitingInvitationId, setReinvitingInvitationId] = useState<string | null>(null);
  const [latestInvitation, setLatestInvitation] = useState<{
    id: string;
    email: string;
    expiresAt: string;
    link: string;
  } | null>(null);
  const [emailConfirmation, setEmailConfirmation] = useState<{
    id: string;
    email: string;
    expiresAt: string;
    link: string;
  } | null>(null);
  const [emailConfirmationFailed, setEmailConfirmationFailed] = useState(false);
  const [reinvitationFailed, setReinvitationFailed] = useState(false);
  const deleteMutation = useDeleteVaultParticipantMutation(vault.id);
  const nextInvitationExpiration = [
    ...createdInvitations.map(({ expiresAt }) => expiresAt),
    ...participants.flatMap((participant) =>
      participant.kind === "INVITATION" && participant.invitationState === "PENDING" && participant.expiresAt
        ? [participant.expiresAt]
        : [],
    ),
  ].reduce((nearest, expiresAt) => {
    const expiry = Date.parse(expiresAt);
    return Number.isFinite(expiry) && expiry > now ? Math.min(nearest, expiry) : nearest;
  }, Number.POSITIVE_INFINITY);
  useEffect(() => {
    if (!Number.isFinite(nextInvitationExpiration)) return;
    const timer = window.setTimeout(
      () => {
        const currentTime = Date.now();
        setNow(currentTime);
        const expiredIds = new Set([
          ...createdInvitations.filter(({ expiresAt }) => Date.parse(expiresAt) <= currentTime).map(({ id }) => id),
          ...participants
            .filter(
              (participant) =>
                participant.kind === "INVITATION" &&
                participant.invitationState === "PENDING" &&
                participant.expiresAt !== null &&
                Date.parse(participant.expiresAt) <= currentTime,
            )
            .flatMap((participant) => (participant.invitationId ? [participant.invitationId] : [])),
        ]);
        if (!expiredIds.size) return;
        setPendingLinks((current) => {
          const next = { ...current };
          for (const id of expiredIds) delete next[id];
          return next;
        });
        setCopiedInvitationId((current) => (current && expiredIds.has(current) ? null : current));
        if (latestInvitation && expiredIds.has(latestInvitation.id)) setEmailConfirmationFailed(false);
        setLatestInvitation((current) => (current && expiredIds.has(current.id) ? null : current));
        setEmailConfirmation((current) => (current && expiredIds.has(current.id) ? null : current));
        onCreated();
      },
      Math.max(0, nextInvitationExpiration - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [createdInvitations, latestInvitation, nextInvitationExpiration, onCreated, now, participants]);
  const replacedInvitationIds = new Set(
    createdInvitations.flatMap(({ replacesInvitationId }) => (replacesInvitationId ? [replacesInvitationId] : [])),
  );
  const createdInvitationEmails = new Set(createdInvitations.map(({ email }) => normalizedInvitationEmail(email)));
  const visibleParticipants = participants.filter((participant) => {
    if (participant.invitationId && replacedInvitationIds.has(participant.invitationId)) return false;
    if (participant.invitationId && createdInvitations.some(({ id }) => id === participant.invitationId)) return true;
    if (!isExpiredInvitation(participant, now)) return true;
    return !createdInvitationEmails.has(normalizedInvitationEmail(participant.email));
  });
  const invited = [
    ...visibleParticipants,
    ...createdInvitations
      .filter(({ id }) => !participants.some((participant) => participant.invitationId === id))
      .map(({ id, email, expiresAt }) => ({
        key: `invitation:${id}`,
        email,
        kind: "INVITATION" as const,
        userId: null,
        invitationId: id,
        invitationState: Date.parse(expiresAt) <= now ? ("EXPIRED" as const) : ("PENDING" as const),
        invitedAt: new Date(Date.parse(expiresAt) - 7 * 24 * 60 * 60 * 1_000).toISOString(),
        expiresAt,
        permissionOverrides: null,
        effectiveAccountPermissions: null,
        permissionsRevision: null,
      })),
  ];
  async function removeParticipant() {
    if (readOnlyPreview) return;
    if (!participantToDelete) return;
    const participantType = participantToDelete.kind === "MEMBER" ? "member" : "invitation";
    try {
      await deleteMutation.mutateAsync(participantToDelete);
      captureAnalyticsEvent(ANALYTICS_EVENTS.sharedVaultParticipantRemoved, { participant_type: participantType });
      const invitationId = participantToDelete.invitationId;
      if (invitationId) {
        setCreatedInvitations((current) => current.filter(({ id }) => id !== invitationId));
        setPendingLinks((current) => {
          const next = { ...current };
          delete next[invitationId];
          return next;
        });
        setCopiedInvitationId((current) => (current === invitationId ? null : current));
        setLatestInvitation((current) => (current?.id === invitationId ? null : current));
        setEmailConfirmation((current) => (current?.id === invitationId ? null : current));
        setEmailConfirmationFailed(false);
      }
      setParticipantToDelete(null);
    } catch (error) {
      captureAnalyticsEvent(ANALYTICS_EVENTS.sharedVaultOperationFailed, {
        operation: "remove_participant",
        failure_code: "unknown",
      });
      throw error;
    }
  }
  async function copyPendingInvitation(invitationId: string) {
    if (readOnlyPreview) return;
    const link = pendingLinks[invitationId];
    if (!link) {
      setCopyStatus("unavailable");
      return;
    }
    const invitation = createdInvitations.find(({ id }) => id === invitationId);
    if (invitation && Date.parse(invitation.expiresAt) <= currentInvitationTime()) {
      setPendingLinks((current) => {
        const next = { ...current };
        delete next[invitationId];
        return next;
      });
      setLatestInvitation((current) => (current?.id === invitationId ? null : current));
      setEmailConfirmation((current) => (current?.id === invitationId ? null : current));
      setCopyStatus("unavailable");
      return;
    }
    try {
      await browserClipboard.writeText(link);
      setCopyStatus(null);
      setCopiedInvitationId(invitationId);
    } catch {
      setCopyStatus("failed");
    }
  }
  function rememberInvitation(
    invitation: { id: string; email: string; expiresAt: string; link: string },
    replacedInvitationId?: string,
  ) {
    const currentTime = currentInvitationTime();
    const normalizedEmail = normalizedInvitationEmail(invitation.email);
    const supersededInvitationIds = new Set([
      ...createdInvitations
        .filter(({ email }) => normalizedInvitationEmail(email) === normalizedEmail)
        .map(({ id }) => id),
      ...participants
        .filter(
          (participant) =>
            isExpiredInvitation(participant, currentTime) &&
            normalizedInvitationEmail(participant.email) === normalizedEmail &&
            participant.invitationId !== null,
        )
        .flatMap(({ invitationId }) => (invitationId ? [invitationId] : [])),
      ...(replacedInvitationId ? [replacedInvitationId] : []),
    ]);
    setNow(currentTime);
    const expired = Date.parse(invitation.expiresAt) <= currentTime;
    setPendingLinks((current) => {
      const next = { ...current };
      if (expired) delete next[invitation.id];
      else next[invitation.id] = invitation.link;
      for (const id of supersededInvitationIds) delete next[id];
      return next;
    });
    setCreatedInvitations((current) => [
      ...current.filter(
        ({ id, email }) =>
          id !== invitation.id &&
          !supersededInvitationIds.has(id) &&
          normalizedInvitationEmail(email) !== normalizedEmail,
      ),
      {
        id: invitation.id,
        email: invitation.email,
        expiresAt: invitation.expiresAt,
        ...(replacedInvitationId ? { replacesInvitationId: replacedInvitationId } : {}),
      },
    ]);
    setLatestInvitation(
      expired
        ? null
        : {
            id: invitation.id,
            email: invitation.email,
            expiresAt: invitation.expiresAt,
            link: invitation.link,
          },
    );
    setEmailConfirmation(
      expired
        ? null
        : {
            id: invitation.id,
            email: invitation.email,
            expiresAt: invitation.expiresAt,
            link: invitation.link,
          },
    );
    setEmailConfirmationFailed(false);
    onCreated();
  }
  function confirmEmailDelivery() {
    if (!emailConfirmation) return;
    if (Date.parse(emailConfirmation.expiresAt) <= currentInvitationTime()) {
      setEmailConfirmation(null);
      setLatestInvitation((current) => (current?.id === emailConfirmation.id ? null : current));
      return;
    }
    try {
      openInvitationEmailComposer({
        recipientEmail: emailConfirmation.email,
        subject: t("emailSubject"),
        body: t("emailBody", { link: emailConfirmation.link, email: emailConfirmation.email }),
      });
      setEmailConfirmation(null);
      setEmailConfirmationFailed(false);
    } catch {
      setEmailConfirmation(null);
      setEmailConfirmationFailed(true);
    }
  }

  async function reinvite(participant: BrowserVaultParticipant) {
    if (readOnlyPreview) return;
    if (!participant.invitationId) return;
    const expiry = participant.expiresAt ? Date.parse(participant.expiresAt) : Number.NaN;
    const expired =
      participant.invitationState === "EXPIRED" ||
      (participant.invitationState === "PENDING" && Number.isFinite(expiry) && expiry <= currentInvitationTime());
    if (!expired) return;
    setReinvitingInvitationId(participant.invitationId);
    setReinvitationFailed(false);
    try {
      const invitation = await createSharedVaultInvitation(vault.id, participant.email, vault.key, vault.keyVersion);
      const link = secureInvitationLink(invitation.secret);
      captureAnalyticsEvent(ANALYTICS_EVENTS.sharedVaultInvitationReissued);
      rememberInvitation(
        { id: invitation.id, email: participant.email, expiresAt: invitation.expiresAt, link },
        participant.invitationId,
      );
    } catch {
      if (onWorkspaceRefresh) await onWorkspaceRefresh().catch(() => undefined);
      captureAnalyticsEvent(ANALYTICS_EVENTS.sharedVaultOperationFailed, {
        operation: "reinvite",
        failure_code: "unknown",
      });
      setReinvitationFailed(true);
    } finally {
      setReinvitingInvitationId(null);
    }
  }
  return (
    <div className="grid gap-5">
      <InvitationForm
        vault={vault}
        onCreated={(invitation) => rememberInvitation(invitation)}
        onWorkspaceRefresh={onWorkspaceRefresh}
        initialEmail={initialEmail}
        readOnlyPreview={readOnlyPreview}
      />
      {latestInvitation && Date.parse(latestInvitation.expiresAt) > now && (
        <SecureInvitationLink email={latestInvitation.email} link={latestInvitation.link} />
      )}
      {emailConfirmationFailed && (
        <StatusBanner tone="danger" role="alert">
          {t("emailError")}
        </StatusBanner>
      )}
      {emailConfirmation && Date.parse(emailConfirmation.expiresAt) > now && (
        <ConfirmationDialog
          title={t("sendEmailConfirmTitle")}
          description={t("sendEmailConfirmDescription", { email: emailConfirmation.email })}
          confirmLabel={t("sendEmailConfirm")}
          onCancel={() => setEmailConfirmation(null)}
          onConfirm={confirmEmailDelivery}
        />
      )}
      <section className="grid gap-3" aria-labelledby="invited-users-title">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id="invited-users-title" className="font-bold text-ink-strong">
              {t("usersTitle")}
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">{t("usersDescription")}</p>
          </div>
          <ContextualHelpButton topic="sharedVaultPermissions" />
        </div>
        {loading && <SectionLoadingPlaceholder rows={2} label={t("loading")} />}
        {failed && (
          <StatusBanner tone="danger" role="alert">
            {t(invited.length ? "nextError" : "listError")}
          </StatusBanner>
        )}
        {!loading && !failed && !invited.length && (
          <p className="rounded-md border border-dashed bg-muted/30 p-5 text-center text-sm text-muted-foreground">
            {t("empty")}
          </p>
        )}
        {!!invited.length && (
          <ul className="grid list-none gap-2 p-0">
            {invited.map((participant) => {
              const invitationId = participant.kind === "INVITATION" ? participant.invitationId : null;
              const expiresAt = participant.expiresAt ? Date.parse(participant.expiresAt) : Number.NaN;
              const expired =
                participant.invitationState === "EXPIRED" ||
                (participant.invitationState === "PENDING" && Number.isFinite(expiresAt) && expiresAt <= now);
              const linkAvailable = invitationId ? Boolean(pendingLinks[invitationId]) : false;
              return (
                <li
                  key={participant.key}
                  className="grid min-w-0 items-start gap-3 rounded-md border bg-card p-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center"
                >
                  <span className="grid min-w-0 gap-1">
                    <strong className="min-w-0 truncate text-sm" title={participant.email}>
                      {participant.email}
                    </strong>
                    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <Badge
                        className={
                          expired ? "w-fit bg-danger-surface text-destructive" : "w-fit bg-muted text-muted-foreground"
                        }
                      >
                        {participant.kind === "MEMBER" ? t("active") : expired ? t("expired") : t("pending")}
                      </Badge>
                    </span>
                    {participant.effectiveAccountPermissions && (
                      <span className="min-w-0 max-w-full break-words text-xs leading-5 text-muted-foreground">
                        <PermissionSummary permissions={participant.effectiveAccountPermissions.permissions} />
                      </span>
                    )}
                  </span>
                  <span className="flex min-w-0 flex-wrap items-center justify-start gap-1 lg:justify-end">
                    {expired && (
                      <Button
                        variant="outline"
                        className="min-h-11 flex-1 sm:flex-none"
                        type="button"
                        disabled={reinvitingInvitationId === invitationId}
                        aria-busy={reinvitingInvitationId === invitationId}
                        onClick={() => void reinvite(participant)}
                      >
                        <RefreshCw className={reinvitingInvitationId === invitationId ? "animate-spin" : undefined} />
                        {reinvitingInvitationId === invitationId ? t("reinviting") : t("reinvite")}
                      </Button>
                    )}
                    {invitationId && !expired && (
                      <Button
                        variant="ghost"
                        size="icon"
                        type="button"
                        aria-label={t(linkAvailable ? "copyPending" : "copyUnavailableLabel", {
                          email: participant.email,
                        })}
                        title={
                          linkAvailable
                            ? copiedInvitationId === invitationId
                              ? t("pendingCopied")
                              : t("copy")
                            : t("copyUnavailableTitle")
                        }
                        onClick={() => void copyPendingInvitation(invitationId)}
                      >
                        {linkAvailable ? (
                          copiedInvitationId === invitationId ? (
                            <Check />
                          ) : (
                            <Clipboard />
                          )
                        ) : (
                          <ClipboardX />
                        )}
                      </Button>
                    )}
                    {participant.kind === "MEMBER" && (
                      <Button
                        variant="ghost"
                        size="icon"
                        type="button"
                        aria-label={t("configurePermissions", { email: participant.email })}
                        onClick={() => setParticipantToConfigure(participant)}
                      >
                        <Settings2 />
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      type="button"
                      aria-label={t("viewAudit", { email: participant.email })}
                      title={participant.userId ? t("viewAuditTitle") : t("auditUnavailable")}
                      disabled={!participant.userId}
                      onClick={() => onAudit(participant)}
                    >
                      <ScrollText />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-destructive hover:bg-danger-surface hover:text-destructive"
                      type="button"
                      aria-label={t("deleteLabel", { email: participant.email })}
                      onClick={() => setParticipantToDelete(participant)}
                    >
                      <Trash2 />
                    </Button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {reinvitationFailed && (
          <StatusBanner tone="danger" role="alert">
            {t("reinviteError")}
          </StatusBanner>
        )}
        {copyStatus && (
          <StatusBanner
            tone={copyStatus === "failed" ? "danger" : "warning"}
            role={copyStatus === "failed" ? "alert" : "status"}
          >
            {t(copyStatus === "failed" ? "copyError" : "copyUnavailable")}
          </StatusBanner>
        )}
        {hasMore && (
          <Button variant="outline" type="button" disabled={loadingMore} onClick={onLoadMore}>
            {loadingMore ? t("loading") : t("loadMore")}
          </Button>
        )}
        {!!invited.length && !hasMore && (
          <p className="text-center text-xs text-muted-foreground" aria-live="polite">
            {t("allLoaded")}
          </p>
        )}
      </section>
      {participantToDelete && (
        <ConfirmationDialog
          title={participantToDelete.kind === "MEMBER" ? t("revokeTitle") : t("deleteTitle")}
          description={
            participantToDelete.kind === "MEMBER"
              ? t("revokeDescription", { email: participantToDelete.email })
              : t("deleteDescription", { email: participantToDelete.email })
          }
          confirmLabel={participantToDelete.kind === "MEMBER" ? t("revoke") : t("delete")}
          danger
          pending={deleteMutation.isPending}
          onCancel={() => setParticipantToDelete(null)}
          onConfirm={() => void removeParticipant()}
        />
      )}
      {participantToConfigure?.userId &&
        participantToConfigure.permissionOverrides &&
        participantToConfigure.effectiveAccountPermissions &&
        participantToConfigure.permissionsRevision && (
          <MemberPermissionsDialog
            key={`${participantToConfigure.userId}:${participantToConfigure.permissionsRevision}`}
            vaultId={vault.id}
            participant={participantToConfigure}
            onClose={() => setParticipantToConfigure(null)}
            readOnlyPreview={readOnlyPreview}
          />
        )}
    </div>
  );
}

function InvitationForm({
  vault,
  onCreated,
  onWorkspaceRefresh,
  initialEmail = "",
  readOnlyPreview = false,
}: {
  vault: MembershipVault;
  onCreated: (invitation: { id: string; email: string; expiresAt: string; link: string }) => void;
  onWorkspaceRefresh?: () => Promise<void>;
  initialEmail?: string;
  readOnlyPreview?: boolean;
}) {
  const t = useTranslations("VaultManagement.invitations");
  const [error, setError] = useState(false);
  const form = useForm({
    defaultValues: { email: initialEmail },
    onSubmit: async ({ value }) => {
      if (readOnlyPreview) return;
      setError(false);
      try {
        const email = value.email.trim().toLowerCase();
        const invitation = await createSharedVaultInvitation(vault.id, email, vault.key, vault.keyVersion);
        const link = secureInvitationLink(invitation.secret);
        captureAnalyticsEvent(ANALYTICS_EVENTS.sharedVaultInvitationCreated);
        form.reset();
        onCreated({ id: invitation.id, email, expiresAt: invitation.expiresAt, link });
      } catch {
        if (onWorkspaceRefresh) await onWorkspaceRefresh().catch(() => undefined);
        captureAnalyticsEvent(ANALYTICS_EVENTS.sharedVaultOperationFailed, {
          operation: "invite",
          failure_code: "unknown",
        });
        setError(true);
      }
    },
  });
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        void form.handleSubmit();
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 font-bold text-ink-strong">
            <MailPlus className="size-5" />
            {t("formTitle")}
          </h3>
          <p className="mt-1 text-sm leading-5 text-muted-foreground">{t("formDescription")}</p>
        </div>
        <ContextualHelpButton topic="sharedVaultInvitations" />
      </div>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <form.Field
          name="email"
          validators={{
            onSubmit: ({ value }) => (/^\S+@\S+\.\S+$/.test(value.trim()) ? undefined : t("invalidEmail")),
          }}
        >
          {(field) => (
            <div className="grid gap-2">
              <Label htmlFor="invitation-email">{t("recipientEmail")}</Label>
              <Input
                id="invitation-email"
                type="email"
                value={field.state.value}
                onChange={(event) => field.handleChange(event.target.value)}
                autoComplete="email"
                aria-invalid={field.state.meta.errors.length > 0}
                aria-describedby={field.state.meta.errors.length ? "invitation-email-error" : undefined}
                required
              />
              <FormFieldError id="invitation-email-error" errors={field.state.meta.errors} />
            </div>
          )}
        </form.Field>
        <form.Subscribe<boolean> selector={(state) => state.isSubmitting}>
          {(pending) => (
            <Button className="w-full sm:w-auto" type="submit" disabled={pending}>
              {pending ? t("creating") : t("create")}
            </Button>
          )}
        </form.Subscribe>
      </div>
      {error && (
        <StatusBanner tone="danger" role="alert">
          {t("createError")}
        </StatusBanner>
      )}
    </form>
  );
}

function SecureInvitationLink({ email, link }: { email: string; link: string }) {
  const t = useTranslations("VaultManagement.invitations");
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [emailOpened, setEmailOpened] = useState(false);
  const [emailFailed, setEmailFailed] = useState(false);
  function sendEmail() {
    try {
      openInvitationEmailComposer({
        recipientEmail: email,
        subject: t("emailSubject"),
        body: t("emailBody", { link, email }),
      });
      setEmailOpened(true);
      setEmailFailed(false);
    } catch {
      setEmailFailed(true);
    }
  }
  async function copyLink() {
    try {
      await browserClipboard.writeText(link);
      setCopied(true);
      setCopyFailed(false);
    } catch {
      setCopyFailed(true);
    }
  }
  return (
    <div className="grid min-w-0 gap-2 rounded-md border border-success/20 bg-success-surface p-3">
      <p className="text-sm font-bold text-success">{t("ready")}</p>
      <p className="text-sm text-muted-foreground">{t("deliveryDescription", { email })}</p>
      <output className="min-w-0 break-all rounded-sm bg-card p-2 font-mono text-xs" aria-label={t("secureLink")}>
        {link}
      </output>
      <div className="flex flex-wrap gap-2 sm:justify-end">
        <Button type="button" onClick={sendEmail}>
          {emailOpened ? <Check /> : <Mail />}
          {emailOpened ? t("emailOpened") : t("sendEmail")}
        </Button>
        <Button variant="outline" type="button" onClick={() => void copyLink()}>
          {copied ? <Check /> : <Clipboard />}
          {copied ? t("copied") : t("copy")}
        </Button>
      </div>
      {emailOpened && (
        <StatusBanner tone="success" role="status">
          {t("emailOpened")}
        </StatusBanner>
      )}
      {emailFailed && (
        <StatusBanner tone="danger" role="alert">
          {t("emailError")}
        </StatusBanner>
      )}
      {copyFailed && (
        <StatusBanner tone="danger" role="alert">
          {t("copyError")}
        </StatusBanner>
      )}
    </div>
  );
}
