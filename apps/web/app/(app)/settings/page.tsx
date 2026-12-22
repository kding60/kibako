import { getAuthenticatorName } from "@better-auth/passkey";
import { defaultPacks } from "@core/packs";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { ChatApprovalsSetting } from "@/components/app/chat-approvals-setting";
import { CopyField } from "@/components/app/copy-field";
import { PackSettingsRow } from "@/components/app/pack-settings-row";
import { PageHeader } from "@/components/app/page-header";
import { type PasskeyRow, PasskeySettings } from "@/components/app/passkey-settings";
import { StorageSettings } from "@/components/app/storage-settings";
import { usageDto } from "@/lib/media/messages";
import { getAuth } from "@/lib/server/auth";
import { getMediaService, getServices } from "@/lib/server/container";
import { withTenantBatch } from "@/lib/server/db";
import { getEnv } from "@/lib/server/env";
import { loadPackSettings } from "@/lib/server/reads";
import { requireUser, type SessionUser } from "@/lib/server/session";
import { getTimeZone } from "@/lib/server/time-zone";
import { packLead } from "@/lib/view-utils/format";
import { unwrap } from "@/lib/view-utils/result";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Settings" };

/** For AI apps that do not call get_context on their own. */
const MEMORY_INSTRUCTION =
  "At the start of every conversation, call Kibako's get_context tool. Save what I ask you to remember in Kibako.";

export default async function SettingsPage() {
  const user = await requireUser();
  const services = getServices(user);
  const [[packsR, settingsR, storage], passkeys] = await Promise.all([
    withTenantBatch(user.id, () =>
      Promise.all([loadPackSettings(user), services.userSettings.get(user.id), loadStorage(user)]),
    ),
    loadPasskeys(user),
  ]);
  const packs = unwrap(packsR).packs;
  const settings = unwrap(settingsR);
  const endpoint = `${getEnv().APP_URL}/api/mcp`;

  return (
    <div>
      <PageHeader
        title="Settings"
        description="What your assistant may save on its own, and how to connect one."
      />

      <SettingsSection
        id="packs-heading"
        title="Packs"
        description="Turn a pack off to stop your assistant writing to it; you can still browse and edit it here. Archiving always waits in Suggestions first."
        first
      >
        <ul className="divide-y divide-rule">
          {packs.map((p) => (
            <PackSettingsRow
              key={p.packType}
              packType={p.packType}
              displayName={p.displayName}
              description={packLead(defaultPacks.find((d) => d.type === p.packType) ?? p)}
              icon={p.icon}
              enabled={p.enabled}
              captureMode={p.captureMode}
              defaultCaptureMode={p.defaultCaptureMode}
              captureModeOverridden={p.captureModeOverridden}
            />
          ))}
        </ul>
      </SettingsSection>

      <SettingsSection
        id="approvals-heading"
        title="Approvals"
        description="Where suggestions can be approved."
      >
        <ChatApprovalsSetting enabled={settings.allowChatApprovals} />
      </SettingsSection>

      <SettingsSection
        id="storage"
        title="Storage"
        description="Photos you add to recipes. Each is stored in three sizes for different screens; the original file is not kept."
      >
        {storage ? (
          <StorageSettings usage={storage.usage} largest={storage.largest} />
        ) : (
          <p className="text-muted-foreground">Photo storage is not available right now.</p>
        )}
      </SettingsSection>

      <SettingsSection
        id="sign-in-heading"
        title="Sign-in"
        description="Passkeys let you sign in with your fingerprint, face or device PIN. Your password keeps working."
      >
        <PasskeySettings passkeys={passkeys} />
      </SettingsSection>

      <SettingsSection
        id="mcp-heading"
        title="Connect an assistant"
        description="Any MCP client that supports remote servers with OAuth can connect. You sign in and approve access the first time."
      >
        <div className="flex flex-col gap-7">
          <div className="flex flex-col gap-2">
            <h3 className="font-semibold">Server URL</h3>
            <CopyField value={endpoint} label="server URL" />
          </div>
          <div className="flex flex-col gap-2">
            <h3 className="font-semibold">Claude Code</h3>
            <CopyField value={`claude mcp add --transport http kibako ${endpoint}`} label="command" />
            <p className="text-muted-foreground text-xs">
              Then run <code className="font-mono">/mcp</code> in Claude Code to sign in.
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <h3 className="font-semibold">Claude.ai and Claude Desktop</h3>
            <ol className="list-decimal space-y-1.5 pl-5 text-muted-foreground marker:text-foreground/60 marker:tabular-nums">
              <li>Open Settings, then Connectors, and choose “Add custom connector”.</li>
              <li>Paste the server URL above and add it.</li>
              <li>Choose Connect, sign in here, and approve access.</li>
            </ol>
          </div>
          <div className="flex flex-col gap-2">
            <h3 className="font-semibold">Bring your memory along</h3>
            <p className="text-muted-foreground">
              Your pinned memories are sent to an assistant when a conversation starts. If yours seems not to
              know them, paste this into its custom instructions.{" "}
              <Link href="/packs/memory/assistants" className="link hover:text-foreground">
                See what they are told
              </Link>
            </p>
            <CopyField value={MEMORY_INSTRUCTION} label="custom instruction" />
          </div>
        </div>
      </SettingsSection>
    </div>
  );
}

/**
 * The owner's passkeys, newest first. Empty for the read-only demo (its session may not read them)
 * or when the auth API fails: the section then just offers to add one.
 */
async function loadPasskeys(user: SessionUser): Promise<PasskeyRow[]> {
  if (user.readOnly) return [];
  try {
    const [rows, timeZone] = await Promise.all([
      getAuth().api.listPasskeys({ headers: await headers() }),
      getTimeZone(),
    ]);
    const date = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone });
    return [...rows]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((p) => ({
        id: p.id,
        provider: getAuthenticatorName(p.aaguid) ?? null,
        added: `Added ${date.format(new Date(p.createdAt))}`,
      }));
  } catch {
    return [];
  }
}

/** Storage use and the largest photos (spec 07 §5); null when the media store is misconfigured. */
async function loadStorage(user: SessionUser) {
  try {
    const r = await getMediaService(user).storage(user.id, 10);
    if (!r.ok) return null;
    return {
      usage: usageDto(r.value.usage),
      largest: r.value.largest.map((p) => ({
        id: p.id,
        src: p.src,
        bytes: p.bytes,
        recordId: p.recordId,
        recordTitle: p.recordTitle,
        archived: p.recordStatus === "archived",
      })),
    };
  } catch (error) {
    console.error("[media] storage unavailable:", error instanceof Error ? error.message : error);
    return null;
  }
}

/** A settings group: heading and explanation in the left column, controls on the right. */
function SettingsSection({
  id,
  title,
  description,
  first,
  children,
}: {
  id: string;
  title: string;
  description: string;
  first?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className={
        first
          ? "grid gap-x-14 gap-y-5 pb-10 lg:grid-cols-[17rem_minmax(0,1fr)]"
          : "grid gap-x-14 gap-y-5 border-rule border-t py-10 lg:grid-cols-[17rem_minmax(0,1fr)]"
      }
    >
      <div>
        <h2 id={id} className="t-section scroll-mt-20">
          {title}
        </h2>
        <p className="mt-2 text-muted-foreground">{description}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
