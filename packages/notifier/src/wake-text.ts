/** Human-visible wake label only. The full UUID remains the canonical identity in NOMOS. */
export const wakeTaskText = (uuid: string, state: string): string => {
  const compact = uuid.replaceAll("-", "").toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(compact)) throw new Error("invalid task UUID");
  const suffix = compact.slice(-10);
  return `Task ${suffix} moved to ${state}. Check NOMOS.`;
};
