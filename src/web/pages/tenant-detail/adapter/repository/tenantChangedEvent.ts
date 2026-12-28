export const notifyTenantChanged = (): void => {
  const dispatchEvent = globalThis.dispatchEvent as unknown as
    | ((event: Event) => boolean)
    | undefined;
  if (typeof dispatchEvent === "function")
    dispatchEvent.call(globalThis, new Event("tenant-changed"));
};
