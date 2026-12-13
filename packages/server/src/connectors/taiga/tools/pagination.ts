import { z } from "zod";
import { TaigaClient } from "../client.js";

/** The one `page` argument every cut list tool takes (Taiga answers 30 rows a page). */
export const pageArg = z.number().int().min(1).optional().describe("Page number (default 1). When the answer says has_more, ask for next_page.");

/**
 * The one list read of the Connector. A list that fits one page answers the plain array, as before. When Taiga says there is a next page
 * (a non-empty x-pagination-next, the next page URL) or a later page was asked, the answer is { results, page, has_more, next_page } so a caller never takes a cut list for the whole.
 */
export async function listPage(client: TaigaClient, path: string, params: { page?: number } & Record<string, unknown>): Promise<unknown> {
  const { data, headers } = await client.getPage(path, params);
  const page = params.page ?? 1;
  const hasMore = Boolean(headers.get("x-pagination-next"));
  if (!hasMore && page === 1) return data;
  return { results: data, page, has_more: hasMore, next_page: hasMore ? page + 1 : null };
}
