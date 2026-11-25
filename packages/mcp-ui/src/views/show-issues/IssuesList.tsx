import type { CSSProperties } from 'react';
import { CheckIcon } from '../../shared/icons';
import { Message } from '../../shared/Message';
import { IssueRow } from './IssueRow';
import { type IssueKey, type IssueSummary, issueKey } from './issues-schema';

/** What the list shows: the page's rows, or what stands in for them. */
export type ListContent =
  /** The tool call that opened the view gave no list. */
  | { status: 'unavailable'; reason: string }
  /** A page of placeholder rows, `rows` of them. */
  | { status: 'loading'; rows: number }
  | { status: 'failed'; message: string }
  /**
   * No issues. With `incompleteChecks`, some checks couldn't be read, so an
   * empty list isn't "no issues".
   */
  | { status: 'empty'; incompleteChecks: boolean }
  | {
      status: 'ready';
      items: IssueSummary[];
      isSelected: (key: IssueKey) => boolean;
      onToggle: (issue: IssueSummary) => void;
    };

/**
 * One view page of issues, or what stands in for it: loading rows, the
 * error, or the empty state. Once the list has more than one page, it keeps
 * a full page's height (`reserve`, the rows per page), so a short last page
 * doesn't make the chat jump.
 */
export function IssuesList({
  content,
  reserve,
}: {
  content: ListContent;
  reserve?: number;
}) {
  return (
    <ul
      className="issues-list"
      data-reserve={reserve !== undefined}
      style={
        reserve === undefined
          ? undefined
          : ({ '--sb-view-show-issues-page-size': reserve } as CSSProperties)
      }
    >
      <ListItems content={content} />
    </ul>
  );
}

/** The list's items for its content. */
function ListItems({ content }: { content: ListContent }) {
  switch (content.status) {
    case 'unavailable':
      return <UnavailableStatus reason={content.reason} />;
    case 'loading':
      return <LoadingRows count={content.rows} />;
    case 'failed':
      return <FailedStatus {...content} />;
    case 'empty':
      return <EmptyStatus {...content} />;
    case 'ready':
      return <IssueRows {...content} />;
    default:
      return content satisfies never;
  }
}

/** The tool call that opened the view gave no list. */
function UnavailableStatus({ reason }: { reason: string }) {
  return (
    <li data-slot="status" data-state="unavailable">
      <Message tone="error">Issues are unavailable. {reason}</Message>
    </li>
  );
}

/** A page of placeholder rows, each shaped like an issue's two lines. */
function LoadingRows({ count }: { count: number }) {
  return Array.from({ length: count }, (_, index) => (
    <li key={index} data-slot="skeleton-row" aria-hidden="true">
      <span data-slot="skeleton" data-width="long" />
      <span data-slot="skeleton" data-width="short" />
    </li>
  ));
}

/** Why the page couldn't be loaded. Refresh, in the header, starts over. */
function FailedStatus({ message }: Extract<ListContent, { status: 'failed' }>) {
  return (
    <li data-slot="status" data-state="failed">
      <Message tone="error">{message}</Message>
    </li>
  );
}

/** No issues: all clear, or only in the checks that could be read. */
function EmptyStatus({
  incompleteChecks,
}: Extract<ListContent, { status: 'empty' }>) {
  if (incompleteChecks) {
    return (
      <li data-slot="status" data-state="empty">
        <Message>No issues found in the checks that could be read.</Message>
      </li>
    );
  }
  return (
    <li data-slot="status" data-state="empty">
      <CheckIcon slot="empty-icon" />
      <Message>No issues found</Message>
    </li>
  );
}

/** The page's issues, one selectable row each. */
function IssueRows({
  items,
  isSelected,
  onToggle,
}: Extract<ListContent, { status: 'ready' }>) {
  return items.map((issue) => {
    const key = issueKey(issue);
    return (
      <IssueRow
        key={key}
        issue={issue}
        selected={isSelected(key)}
        onToggle={onToggle}
      />
    );
  });
}
