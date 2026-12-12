// Shared 20-unit outline set. All icons supplement native text labels.
const artwork={
  simulation:'<circle cx="10" cy="10" r="5.7"/><path d="M4.4 9.2C.2 13 1 15.8 5.9 14.8s11.9-5.4 12.2-8.3c.2-1.5-1.9-1.8-4.1-1.2"/><path d="m9 7.4 3.5 2.5L9 12.4Z" fill="currentColor" stroke-width=".6"/>',
  cancel:'<path d="m5 5 10 10M15 5 5 15"/>',
  forward:'<path d="M3 10h14m-6-6 6 6-6 6"/>',
  import:'<path d="M3 13v3a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3M10 13V2m-4 7 4 4 4-4"/>',
  resume:'<path d="M3 9a7 7 0 1 1 2 6M2.5 4.8v4.6h4.6M10 6v4l2.5 1.5"/>',
  remove:'<path d="M2.5 5h15M8 5V2.5h4V5M5 5l.7 11a1.5 1.5 0 0 0 1.5 1.5h5.6a1.5 1.5 0 0 0 1.5-1.5L15 5M8.4 8v6m3.2-6v6"/>',
  save:'<path d="M3 4a1 1 0 0 1 1-1h9l4 4v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1ZM6 3v5h7V3M6.5 17v-5h7v5"/>',
  newRun:'<path d="M3 10h14M10 3v14"/>',
  hide:'<path d="M2.5 4h15v12h-15ZM12 4v12m-6.5-9 3 3-3 3"/>',
  panel:'<rect x="2.5" y="3.5" width="15" height="13" rx="1.8"/><path d="M12 4v12m2.5-8.5h.4m-.4 2.5h.4"/>',
  suit:'<path d="M2.5 17v-7a7.5 7.5 0 0 1 15 0v7M6 17v-7a4 4 0 0 1 8 0v7M8 13h4m-2.5-2.5 2.5 2.5-2.5 2.5"/>',
  arm:'<path d="M4 17h12M7 17l2-4M13 17l-1.5-4M8 10 4.5 6.5M7 4l5-1 2.5 3.5m-2 2 2-2 2.5-1M12 8l1 3m4-5 1 2"/><circle cx="10" cy="11" r="2.5"/><circle cx="5.5" cy="5" r="2"/>',
  map:'<circle cx="10" cy="10" r="7.5"/><ellipse cx="10" cy="10" rx="3.3" ry="7.5"/><path d="M2.5 10h15"/>',
  settings:'<path d="M3 5h3m4 0h7M3 10h8m4 0h2M3 15h3m4 0h7"/><circle cx="8" cy="5" r="1.75"/><circle cx="13" cy="10" r="1.75"/><circle cx="8" cy="15" r="1.75"/>',
  station:'<path d="M2.5 2.5h4v15h-4Zm11 0h4v15h-4ZM6.5 9h7M8.5 9v5h3V9M10 14v3"/>',
  info:'<circle cx="10" cy="10" r="7.5"/><path d="M10 9v4m0-7h.01"/>',
  normal:'<circle cx="10" cy="10" r="7.5"/><path d="m6.5 10 2.4 2.4 4.6-4.8"/>',
  alert:'<path d="M9 3.5a1.1 1.1 0 0 1 2 0L18 16a1 1 0 0 1-1 .9H3A1 1 0 0 1 2 16ZM10 8v3.5m0 2.4h.01"/>',
  home:'<path d="M8 5 3 10l5 5m-5-5h14"/>',
  overview:'<rect x="3" y="3" width="5" height="5" rx=".8"/><rect x="12" y="3" width="5" height="5" rx=".8"/><rect x="3" y="12" width="5" height="5" rx=".8"/><rect x="12" y="12" width="5" height="5" rx=".8"/>',
  orbit:'<ellipse cx="10" cy="10" rx="8.8" ry="4" transform="rotate(-38 10 10)"/><circle cx="10" cy="10" r="1.8"/><circle cx="4" cy="6" r="1" fill="currentColor"/>',
  dock:'<path d="M1.5 6.5h5v7h-5M8.5 5v10M18.5 6.5h-5v7h5M11.5 5v10"/>',
  power:'<path d="M11.3 2 4 11h5.3l-.6 7L16 9h-5.3Z"/>',
  stores:'<path d="m10 2 7 4v8l-7 4-7-4V6Zm-7 4 7 4 7-4m-7 4v8m-3.5-14 7 4"/>',
  devices:'<rect x="4.5" y="4.5" width="11" height="11" rx="2"/><path d="M8 2v2.5M12 2v2.5M8 15.5V18m4-2.5V18M2 8h2.5M2 12h2.5M15.5 8H18m-2.5 4H18M8 8h4v4H8Z"/>',
  layout:'<rect x="7" y="2" width="6" height="5" rx=".7"/><rect x="2" y="13" width="6" height="5" rx=".7"/><rect x="12" y="13" width="6" height="5" rx=".7"/><path d="M10 7v3m-5 3v-3h10v3"/>',
  records:'<path d="M4 2.5h8l4 4v11H4ZM12 3v4h4M7 10h6m-6 4h6"/>',
}
export type Icon=keyof typeof artwork
export function icon(name:Icon){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.setAttribute('viewBox','0 0 20 20')
  svg.setAttribute('aria-hidden','true')
  svg.setAttribute('class','sim-symbol')
  svg.innerHTML=artwork[name]
  return svg
}
export function decorate(entries:Record<string,Icon>){
  for(const [key,symbol] of Object.entries(entries)){
    document.getElementById('sim-'+key)!.prepend(icon(symbol))
  }
}
