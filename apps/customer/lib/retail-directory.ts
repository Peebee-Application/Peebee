/** Presentation of a paginated directory, not a server-wide search result. */
export function retailDirectoryStatus(input: {
  query: string;
  matched: number;
  loaded: number;
  total: number;
  hasMore: boolean;
  demo: boolean;
}) {
  const { matched, loaded, total, hasMore, demo } = input;
  const searching = input.query.trim().length > 0;
  const count = searching
    ? `${matched} matching · ${loaded} of ${total} loaded`
    : `${loaded} of ${total} ${total === 1 ? "store" : "stores"}`;
  const emptyTitle = searching
    ? hasMore ? "No matches in the loaded stores yet." : "No stores match your search."
    : demo ? "No preview stores in this selection." : "No verified stores in this selection yet.";
  const emptyHelp = hasMore
    ? "Load more stores to continue browsing this selection."
    : searching
      ? "Clear or change your search, or try another department."
      : "Try another department or location.";
  return { count, emptyTitle, emptyHelp, canLoadMore: hasMore };
}
