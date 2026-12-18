import type { ReactNode } from 'react'
import { Info, Map, type LucideIcon } from 'lucide-react'

export const warnings = {
  support: 'Fewer than ten locations contribute to this hotspot. A single location can change its percentage substantially.',
  removal: 'The Jhal Magsi result changes when one measured tile is removed.',
  population: 'Some resident estimates are unavailable. Totals include known estimates only.',
  boundaries: 'The publication date and reuse permissions for these boundaries still need confirmation.',
  overlap: 'Some district boundaries overlap slightly. Each measured tile is counted once.',
}

type Content = { children: ReactNode }
export function PageHeader({ title, children }: Content & { title: string }) {
  return <header className="page-heading"><h1>{title}</h1><p>{children}</p></header>
}
export function Section({ title, children }: Content & { title: string }) {
  return <section className="panel"><h2>{title}</h2>{children}</section>
}
export function Statistic({ label, value, icon: Icon }: { label: string; value: string; icon: LucideIcon }) {
  return <div className="stat"><dt><Icon size={18} aria-hidden />{label}</dt><dd>{value}</dd></div>
}
export function ChartContainer({ title, children }: Content & { title: string }) {
  return <figure className="panel"><figcaption>{title}</figcaption>{children}</figure>
}
export function MapContainer({ children }: { children?: ReactNode }) {
  return <div className="map-space">{children ?? <div className="map-label"><Map size={34} strokeWidth={1.5} aria-hidden />
    <span>Map preview coming soon</span></div>}</div>
}
export function Filter({ label, options, value, onChange }: {
  label: string; options: string[]; value: string; onChange: (value: string) => void
}) {
  return <label>{label}<select value={value} onChange={e => onChange(e.target.value)}>
    {options.map(item => <option key={item}>{item}</option>)}</select></label>
}
export function DataTable({ caption, headers, children }: Content & { caption: string; headers: string[] }) {
  return <div className="overflow-x-auto"><table><caption>{caption}</caption>
    <thead><tr>{headers.map(title => <th scope="col" key={title}>{title}</th>)}</tr></thead>
    <tbody>{children}</tbody></table></div>
}
export function Loading() { return <p className="status" role="status">Loading measurements…</p> }
export function Empty({ children }: Content) { return <p className="status" role="status">{children}</p> }
export function ErrorState({ retry }: { retry: () => void }) {
  return <div className="status" role="alert">We couldn’t load the national summary.
    <button onClick={retry}>Try again</button></div>
}
export function Notice({ children }: Content) {
  return <aside className="notice"><Info size={17} aria-hidden /><div>{children}</div></aside>
}
export function Details({ title, children }: Content & { title: string }) {
  return <details><summary>{title}</summary>{children}</details>
}
