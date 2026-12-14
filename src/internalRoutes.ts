export const internalTitles = { v3:'Ultra Browser v3', welcome:'Welcome to OOton', history: 'History', passwords: 'Passwords', downloads:'Downloads', settings: 'Settings' } as const
export type InternalRoute = keyof typeof internalTitles

export function internalRoute(url: string): InternalRoute | undefined {
  if (/^ooton:\/\/(?:v3|1\.0)\/?$/i.test(url)) return 'v3'
  const match = /^(?:ooton|deepsearch):\/\/(history|passwords|downloads|settings|welcome)\/?$/i.exec(url)
  return match?.[1].toLowerCase() as InternalRoute | undefined
}

export function internalURL(route: InternalRoute) { return 'ooton://' + route }
export const isWebsite = (url: string) => /^https?:\/\//i.test(url)
