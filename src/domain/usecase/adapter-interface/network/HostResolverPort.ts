export interface HostResolverPort {
  resolve(hostname: string): Promise<string[]>;
}
