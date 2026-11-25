import '../../shared/button.css';
import { type ReactNode, type RefObject, useEffect, useRef } from 'react';
import { useAnnouncement } from '../../shared/Announcer';
import { RefreshIcon, SpinnerIcon } from '../../shared/icons';
import { type McpView, useMcpView } from '../../shared/use-mcp-view';
import { registerViewTool, type ViewToolHandle } from '../../shared/view-tools';
import { IssuesList, type ListContent } from './IssuesList';
import {
  type IssueCategory,
  type IssueCheck,
  type IssueKey,
  type IssueSummary,
  type IssueType,
} from './issues-schema';
import { Pager, rangeLabel } from './Pager';
import { type Reload, refreshIssuesViewTool } from './refresh-tool';
import { SelectionBar } from './SelectionBar';
import {
  type ActiveIssuesView,
  issueTypeOf,
  type ListView,
  useIssues,
} from './use-issues';

const TITLE_ID = 'show-issues-title';

/** Shown by a view that a newer one of the same project has retired. */
export const RETIRED_NOTICE = 'A newer issues view is open further down.';

const CATEGORY_NAMES: Record<IssueCategory, string> = {
  security: 'Security',
  performance: 'Performance',
  health: 'Health',
};

/** "Health checks could not be read: …", for a category the server couldn't read. */
export function checkNotice(check: IssueCheck) {
  const text = `${CATEGORY_NAMES[check.type]} checks could not be read`;
  return check.reason ? `${text}: ${check.reason}` : `${text}.`;
}

const plural = (count: number, noun: string) =>
  `${count} ${count === 1 ? noun : `${noun}s`}`;

/** "14:02", in the user's time zone; undefined for a time it can't read. */
function clockTime(iso: string | undefined) {
  if (!iso) return undefined;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}

/**
 * View for the `show_issues` tool: a project's issues, five to a page, to
 * select and hand to the assistant with "Review selected issues (N)".
 */
export function ShowIssues() {
  // `refresh_issues_view` is registered once, before the view connects. It
  // reloads whichever list is mounted when the model calls it.
  const reload = useRef<Reload>(undefined);
  const tool = useRef<ViewToolHandle>(undefined);
  const view = useMcpView<unknown>('supabase-show-issues', {
    onAppCreated: (app) => {
      tool.current = registerViewTool(
        app,
        refreshIssuesViewTool(() => reload.current)
      );
    },
  });
  const type = issueTypeOf(view.input);
  // The list is for one type: a different one (once the input arrives)
  // starts a new list.
  return (
    <IssuesSection
      key={type}
      view={view}
      type={type}
      reload={reload}
      tool={tool}
    />
  );
}

function IssuesSection({
  view,
  type,
  reload,
  tool,
}: {
  view: McpView<unknown>;
  type: IssueType;
  /** Set to this list's reload, for the view tool to call. */
  reload: RefObject<Reload | undefined>;
  tool: RefObject<ViewToolHandle | undefined>;
}) {
  const issues = useIssues(view, type);
  useEffect(() => {
    reload.current =
      issues.status === 'active' && issues.server.kind === 'tools'
        ? issues.server.reload
        : undefined;
  });
  // The host sends a view tool call to any one of the views that has it, so
  // only the active view keeps it.
  const retired = issues.status === 'retired';
  useEffect(() => {
    if (retired) tool.current?.disable();
  }, [retired, tool]);
  return issues.status === 'retired' ? (
    <RetiredIssues />
  ) : (
    <ActiveIssues issues={issues} />
  );
}

/** The labelled section and its "Issues" header, which both states share. */
function IssuesScaffold({
  busy,
  headerEnd,
  children,
}: {
  busy?: boolean;
  /** Follows the title in the header. */
  headerEnd?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      className="show-issues"
      aria-labelledby={TITLE_ID}
      aria-busy={busy}
    >
      <header data-slot="header">
        <h2 data-slot="title" id={TITLE_ID}>
          Issues
        </h2>
        {headerEnd}
      </header>
      {children}
    </section>
  );
}

/** A retired view: the heading and a notice that points to the newer view. */
function RetiredIssues() {
  useAnnouncement(RETIRED_NOTICE);
  return (
    <IssuesScaffold>
      <ul data-slot="notices">
        <li data-slot="notice">{RETIRED_NOTICE}</li>
      </ul>
    </IssuesScaffold>
  );
}

function ActiveIssues({ issues }: { issues: ActiveIssuesView }) {
  const { list, selection, server, review } = issues;
  const listed = list.status === 'listed' ? list : undefined;
  const listing = listed?.listing;
  const ready = listing?.status === 'ready' ? listing : undefined;
  const unreadChecks =
    ready?.checks.filter((check) => check.status === 'unavailable') ?? [];
  const range = pageRange(list, ready?.total);

  useAnnouncement(listAnnouncement(list, range));
  useAnnouncement(listAlert(list), 'assertive');
  const handoff = review.kind === 'message' ? review.handoff : undefined;
  useAnnouncement(handoff?.status === 'handed' ? 'Handed to chat' : undefined);
  useAnnouncement(
    handoff?.status === 'failed' ? handoff.message : undefined,
    'assertive'
  );

  const refreshing = listing?.status === 'loading' && !!listing.request;

  return (
    <IssuesScaffold
      busy={isBusy(list)}
      headerEnd={
        <>
          <ReadAt iso={ready?.readAt} />
          {server.kind === 'tools' && (
            <RefreshButton refreshing={refreshing} onRefresh={server.refresh} />
          )}
        </>
      }
    >
      <Notices
        unreadChecks={unreadChecks}
        dropped={ready?.dropped ?? 0}
        partial={server.kind === 'delivered' ? server.partial : undefined}
      />

      <IssuesList
        content={listContent(list, {
          incompleteChecks: unreadChecks.length > 0,
          isSelected: (key) => selection.has(key),
          onToggle: issues.toggle,
        })}
        reserve={listed?.multiPage ? listed.pageSize : undefined}
      />

      <footer data-slot="footer">
        {listed?.multiPage && (
          <Pager
            label={range}
            hasPrevious={listed.visiblePage.hasPrevious}
            hasNext={listed.visiblePage.hasNext}
            onPrevious={listed.previous}
            onNext={listed.next}
          />
        )}
        <SelectionBar
          count={selection.size}
          action={review}
          onClear={issues.clear}
        />
      </footer>
    </IssuesScaffold>
  );
}

/** Loading the first page (or reloading it) or the next one. */
function isBusy(list: ListView) {
  switch (list.status) {
    case 'unavailable':
      return false;
    case 'listed': {
      const { listing } = list;
      return (
        listing.status === 'loading' ||
        (listing.status === 'ready' && listing.tail.status === 'loading')
      );
    }
    default:
      return list satisfies never;
  }
}

/** "1–5 of 23" for a page with rows; undefined otherwise. */
function pageRange(list: ListView, total: number | undefined) {
  if (list.status !== 'listed') return undefined;
  const { rows, start } = list.visiblePage;
  if (rows.status !== 'ready' || rows.items.length === 0) return undefined;
  return rangeLabel(start, rows.items.length, total);
}

/** What a screen reader hears as the list changes: loading, then the page. */
function listAnnouncement(list: ListView, range: string | undefined) {
  if (list.status === 'unavailable') return undefined;
  const { rows } = list.visiblePage;
  if (rows.status === 'loading') return 'Loading issues';
  if (rows.status === 'ready') {
    return range ? `Issues ${range}` : 'No issues found';
  }
  return undefined;
}

/** What a screen reader must hear at once: why there is no list or page. */
function listAlert(list: ListView) {
  if (list.status === 'unavailable') {
    return `Issues are unavailable. ${list.reason}`;
  }
  const { rows } = list.visiblePage;
  if (rows.status === 'failed') return rows.message;
  return undefined;
}

/** What the list shows: the page's rows, or what stands in for them. */
function listContent(
  list: ListView,
  {
    incompleteChecks,
    isSelected,
    onToggle,
  }: {
    incompleteChecks: boolean;
    isSelected: (key: IssueKey) => boolean;
    onToggle: (issue: IssueSummary) => void;
  }
): ListContent {
  if (list.status === 'unavailable') {
    return { status: 'unavailable', reason: list.reason };
  }
  const { rows } = list.visiblePage;
  switch (rows.status) {
    case 'loading':
      return { status: 'loading', rows: list.pageSize };
    case 'failed':
      return { status: 'failed', message: rows.message };
    case 'ready':
      if (rows.items.length === 0) return { status: 'empty', incompleteChecks };
      return { status: 'ready', items: rows.items, isSelected, onToggle };
    default:
      return rows satisfies never;
  }
}

/** "Read at 14:02", when the time can be read. */
function ReadAt({ iso }: { iso: string | undefined }) {
  const time = clockTime(iso);
  if (!iso || !time) return null;
  return (
    <time data-slot="read-at" dateTime={iso}>
      Read at {time}
    </time>
  );
}

/**
 * Reloads from the first page, and the way out of a failed load. Icon-only,
 * named "Refresh"; a disabled spinner while it reloads (the section is
 * `aria-busy` meanwhile).
 */
function RefreshButton({
  refreshing,
  onRefresh,
}: {
  refreshing: boolean;
  onRefresh: () => void;
}) {
  return (
    <button
      type="button"
      data-size="sm"
      data-slot="refresh"
      aria-label="Refresh"
      title="Refresh"
      disabled={refreshing}
      onClick={onRefresh}
    >
      {refreshing ? <SpinnerIcon /> : <RefreshIcon />}
    </button>
  );
}

/** Checks that couldn't be read, rows that couldn't be shown, and a partial list. */
function Notices({
  unreadChecks,
  dropped,
  partial,
}: {
  unreadChecks: IssueCheck[];
  dropped: number;
  partial: PartialList | undefined;
}) {
  if (unreadChecks.length === 0 && dropped === 0 && !partial) return null;
  return (
    <ul data-slot="notices">
      {unreadChecks.map((check) => (
        <li key={check.type} data-slot="notice" data-tone="warning">
          {checkNotice(check)}
        </li>
      ))}
      {dropped > 0 && (
        <li data-slot="notice" data-tone="warning">
          {plural(dropped, 'issue')} could not be shown.
        </li>
      )}
      {partial && <PartialNotice {...partial} />}
    </ul>
  );
}

/** More issues exist than were delivered, and this host can't load them. */
type PartialList = { shown: number; total?: number };

/** "Showing 10 of 23. Ask the assistant for the rest." */
function PartialNotice({ shown, total }: PartialList) {
  const showing =
    total === undefined
      ? `Showing the first ${plural(shown, 'issue')}.`
      : `Showing ${shown} of ${total}.`;
  return <li data-slot="notice">{showing} Ask the assistant for the rest.</li>;
}
