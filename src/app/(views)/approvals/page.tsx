import { cn } from 'cn'
import { ExternalLink, GitBranch, Inbox, Package, Rocket } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { ApprovalAction } from '@/components/approval-action'
import { AskButton } from '@/components/ask-agent'
import { GitHubConnection } from '@/components/github-connection'
import { SourceDown } from '@/components/states'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { formatAge } from '@/lib/age'
import {
	type ApprovalIssue,
	type ApprovalKind,
	type Approvals,
	loadApprovals,
	type VersionPr,
} from '@/lib/approvals'
import { getOwner } from '@/lib/auth'
import { connectConfigured, getConnection } from '@/lib/github-connection'

export const metadata: Metadata = { title: 'Approvals · Hive' }

// DESIGN.md → Approvals (#178). Read-only lists: actions arrive with the
// GitHub connection (PRs 2 and 3), so the page says so instead of showing
// buttons that do nothing.

const TABS = ['issues', 'deploys', 'releases'] as const
type Tab = (typeof TABS)[number]
const KINDS = ['all', 'suggested', 'blocked', 'holding'] as const
type KindFilter = (typeof KINDS)[number]

const FLASH: Record<string, string> = {
	connected: 'GitHub connected.',
	failed: 'GitHub connection failed. Try again.',
	'wrong-account': 'That GitHub account is not one of the watched owners, so it was not connected.',
}
const flash = (v: string | string[] | undefined) =>
	typeof v === 'string' && FLASH[v] ? (
		<p role="status" className="rounded-md border px-3 py-2 text-sm">
			{FLASH[v]}
		</p>
	) : null

const short = (repo: string) => repo.split('/').pop() ?? repo
const age = (s: number) => formatAge(Date.now() - s * 1000)
const pick = <T extends string>(all: readonly T[], v: string | string[] | undefined, d: T): T =>
	all.find((x) => x === v) ?? d

export default async function ApprovalsPage({ searchParams }: PageProps<'/approvals'>) {
	const sp = await searchParams
	const tab: Tab = pick(TABS, sp['tab'], 'issues')
	const kind: KindFilter = pick(KINDS, sp['kind'], 'all')
	const [result, owner, connection] = await Promise.all([
		loadApprovals(),
		getOwner(),
		getConnection(),
	])
	if (!result.approvals) {
		return <SourceDown source="GitHub">{result.error}, so approvals can&apos;t load.</SourceDown>
	}
	const a = result.approvals
	const counts: Record<Tab, number> = {
		issues: a.issues.length,
		deploys: a.deploys.length,
		releases: a.versionPrs.length,
	}
	return (
		<div className="space-y-6">
			<div className="flex flex-wrap items-start justify-between gap-3">
				<div>
					<h2 className="text-2xl font-semibold tracking-tight">Approvals</h2>
					<p className="text-sm text-muted-foreground">
						Decisions waiting on you across watched repos. Every action runs as your own GitHub
						account, never the bot.
					</p>
				</div>
				{connection ? (
					<GitHubConnection login={connection.login} />
				) : owner && connectConfigured() ? (
					<a href="/api/github/connect" className={buttonVariants({ variant: 'outline' })}>
						<GitBranch aria-hidden />
						Connect GitHub
					</a>
				) : null}
			</div>
			{flash(sp['github'])}
			{!connection && (
				<p className="text-xs text-muted-foreground">
					{owner
						? connectConfigured()
							? 'GitHub is not connected, so this page is read-only.'
							: 'Read-only: set GITHUB_OAUTH_CLIENT_ID and GITHUB_OAUTH_CLIENT_SECRET to connect GitHub.'
						: 'Read-only. Only the owner can connect GitHub and act.'}
				</p>
			)}
			<nav aria-label="Approval lists" className="flex gap-1 border-b">
				{TABS.map((t) => (
					<Link
						key={t}
						href={`/approvals?tab=${t}`}
						aria-current={t === tab ? 'page' : undefined}
						className={cn(
							'-mb-px flex items-center gap-2 border-b-2 px-4 py-2 text-sm capitalize',
							t === tab
								? 'border-primary text-foreground'
								: 'border-transparent text-muted-foreground hover:text-foreground'
						)}
					>
						{t}
						<Badge variant="secondary" className="tabular-nums">
							{counts[t]}
						</Badge>
					</Link>
				))}
			</nav>
			{tab === 'issues' && <IssuesTab issues={a.issues} kind={kind} acting={Boolean(connection)} />}
			{tab === 'deploys' && <DeploysTab a={a} acting={Boolean(connection)} />}
			{tab === 'releases' && <ReleasesTab prs={a.versionPrs} acting={Boolean(connection)} />}
		</div>
	)
}

const EMPTY = (icon: ReactNode, text: string) => (
	<Card className="items-center gap-2 px-6 py-10 text-center text-sm text-muted-foreground">
		{icon}
		{text}
	</Card>
)

const KIND_LABEL: Record<ApprovalKind, string> = {
	suggested: 'Suggested',
	blocked: 'Blocked',
	holding: 'Holding',
}

function IssuesTab({
	issues,
	kind,
	acting,
}: {
	issues: ApprovalIssue[]
	kind: KindFilter
	acting: boolean
}) {
	const shown = kind === 'all' ? issues : issues.filter((i) => i.kind === kind)
	const n = (k: KindFilter) =>
		k === 'all' ? issues.length : issues.filter((i) => i.kind === k).length
	return (
		<div className="space-y-4">
			<nav className="flex w-fit gap-1 rounded-lg border p-1" aria-label="Filter issues">
				{KINDS.map((k) => (
					<Link
						key={k}
						href={`/approvals?tab=issues&kind=${k}`}
						aria-current={k === kind ? 'true' : undefined}
						className={cn(
							'rounded-md px-3 py-1 text-sm capitalize',
							k === kind ? 'bg-muted text-foreground' : 'text-muted-foreground'
						)}
					>
						{k} {n(k)}
					</Link>
				))}
			</nav>
			{shown.length === 0 ? (
				EMPTY(<Inbox className="size-5" aria-hidden />, 'No issues waiting on you.')
			) : (
				<Card className="gap-0 py-0">
					<ul className="divide-y">
						{shown.map((i) => (
							<li
								key={i.url}
								className={cn(
									'flex flex-wrap items-center gap-3 px-4 py-3 sm:px-6',
									i.kind === 'blocked' && 'bg-destructive/5'
								)}
							>
								<div className="min-w-0 flex-1 space-y-1">
									<p className="font-mono text-xs text-muted-foreground">
										{short(i.repo)} #{i.number}
									</p>
									<a
										href={i.url}
										target="_blank"
										rel="noreferrer"
										className="block truncate text-sm font-medium hover:underline"
									>
										{i.title}
									</a>
									<div className="flex flex-wrap gap-1">
										{i.labels.map((l) => (
											<Badge key={l} variant="outline" className="font-mono">
												{l}
											</Badge>
										))}
									</div>
								</div>
								<p className="text-xs text-muted-foreground">
									{KIND_LABEL[i.kind]}
									{i.filedBy ? ` · ${i.filedBy}` : ''} · {age(i.createdAt)} ago
								</p>
								<AskButton
									context={{
										repo: i.repo,
										number: i.number,
										kind: 'issue',
										label: KIND_LABEL[i.kind],
										title: i.title,
										url: i.url,
										people: i.filedBy ? [i.filedBy] : [],
									}}
								/>
								{acting && <IssueActions i={i} />}
								<OpenLink href={i.url} />
							</li>
						))}
					</ul>
				</Card>
			)}
		</div>
	)
}

function DeploysTab({ a, acting }: { a: Approvals; acting: boolean }) {
	if (a.deploysError) {
		return <SourceDown source="GitHub">{a.deploysError}, so deploys can&apos;t load.</SourceDown>
	}
	if (a.deploys.length === 0) {
		return EMPTY(<Rocket className="size-5" aria-hidden />, 'No release is waiting for approval.')
	}
	return (
		<Card className="gap-0 py-0">
			<ul className="divide-y">
				{a.deploys.map((d) => (
					<li key={d.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
						<div className="min-w-0 flex-1">
							<p className="font-mono text-sm">{short(d.repo)}</p>
							<p className="text-xs text-muted-foreground">
								<span className="font-mono">{d.workflow}</span> run #{d.number} · waiting{' '}
								{age(d.createdAt)}
								{d.environments.length > 0 && (
									<>
										{' '}
										on{' '}
										<span className="font-mono">
											{d.environments.map((e) => e.name).join(', ')}
										</span>
									</>
								)}
							</p>
						</div>
						<AskButton
							context={{
								repo: d.repo,
								number: d.number,
								kind: 'gate',
								label: d.workflow,
								title: `${d.workflow} run #${d.number}`,
								url: d.url,
							}}
						/>
						{acting && d.environments.length > 0 && (
							<>
								<ApprovalAction
									label="Reject"
									icon="x"
									variant="destructive"
									comment="required"
									note={`Rejects ${d.environments.map((e) => e.name).join(', ')}.`}
									action={{
										type: 'review-deploy',
										repo: d.repo,
										runId: d.id,
										environmentIds: d.environments.map((e) => e.id),
										approve: false,
									}}
								/>
								<ApprovalAction
									label="Approve"
									icon="check"
									variant="default"
									comment="optional"
									note={`Approves ${d.environments.map((e) => e.name).join(', ')}.`}
									action={{
										type: 'review-deploy',
										repo: d.repo,
										runId: d.id,
										environmentIds: d.environments.map((e) => e.id),
										approve: true,
									}}
								/>
							</>
						)}
						<OpenLink href={d.url} label="Review on GitHub" />
					</li>
				))}
			</ul>
		</Card>
	)
}

const BUMP_CLASS: Record<VersionPr['bump'], string> = {
	major: 'border-destructive/30 bg-destructive/10 text-destructive',
	minor: '',
	patch: '',
}

function ReleasesTab({ prs, acting }: { prs: VersionPr[]; acting: boolean }) {
	if (prs.length === 0) {
		return EMPTY(<Package className="size-5" aria-hidden />, 'No Version Packages PR is open.')
	}
	return (
		<div className="space-y-4">
			{prs.map((p) => (
				<Card key={p.url} className="gap-3 px-4 py-4 sm:px-6">
					<div className="flex flex-wrap items-center gap-2">
						<span className="font-mono text-sm font-semibold">{short(p.repo)}</span>
						<Badge variant="outline" className={cn('font-mono', BUMP_CLASS[p.bump])}>
							{p.bump}
						</Badge>
						<span className="text-xs text-muted-foreground">
							Version Packages #{p.number} · opened {age(p.createdAt)} ago
							{p.packages.length ? ` · ${p.packages.join(', ')}` : ''}
						</span>
						<span className="ml-auto flex items-center gap-2">
							<AskButton
								context={{
									repo: p.repo,
									number: p.number,
									kind: 'release',
									label: `${p.bump} bump`,
									title: `Version Packages #${p.number}`,
									url: p.url,
								}}
							/>
							{p.bump === 'major' && (
								<Badge className="border-warning/30 bg-warning/10 text-warning">
									Needs your go: major
								</Badge>
							)}
							{acting && p.bump === 'major' && (
								<>
									<ApprovalAction
										label="No-go"
										icon="x"
										variant="destructive"
										action={{ type: 'release-go', repo: p.repo, number: p.number, go: false }}
									/>
									<ApprovalAction
										label="Give go"
										icon="check"
										variant="default"
										action={{ type: 'release-go', repo: p.repo, number: p.number, go: true }}
									/>
								</>
							)}
							<OpenLink href={p.url} label="Changelog" />
						</span>
					</div>
					<p className="text-xs text-muted-foreground">
						Checks: {checksLabel(p.checks)}. The Ratchet, Wheeljack and Prowl verdicts live in
						#releases; the gate board reads them in a later PR.
					</p>
				</Card>
			))}
		</div>
	)
}

const checksLabel = (state: string | null) =>
	state === 'SUCCESS'
		? 'green'
		: state === 'FAILURE' || state === 'ERROR'
			? 'red'
			: state
				? 'pending'
				: 'none'

function OpenLink({ href, label = 'Open' }: { href: string; label?: string }) {
	return (
		<a
			href={href}
			target="_blank"
			rel="noreferrer"
			className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}
		>
			{label}
			<ExternalLink aria-hidden />
		</a>
	)
}

function IssueActions({ i }: { i: ApprovalIssue }) {
	const t = { repo: i.repo, number: i.number }
	if (i.kind === 'suggested') {
		return (
			<>
				<ApprovalAction
					label="Approve"
					icon="check"
					variant="default"
					action={{ type: 'approve-issue', ...t }}
				/>
				<ApprovalAction label="Hold" icon="hand" action={{ type: 'hold-issue', ...t }} />
				<ApprovalAction label="Dismiss" icon="x" action={{ type: 'dismiss-issue', ...t }} />
			</>
		)
	}
	if (i.kind === 'blocked') {
		return (
			<ApprovalAction
				label="Answer"
				icon="message"
				comment="required"
				action={{ type: 'answer-issue', ...t }}
			/>
		)
	}
	return <ApprovalAction label="Release hold" icon="play" action={{ type: 'release-hold', ...t }} />
}
