// Local outline symbols keep the toolbar legible when the viewport narrows.
const paths: Record<string,string>={
  library:'m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5',
  tools:'M4 6h4m4 0h8M4 12h9m4 0h3M4 18h3m4 0h9M8 4h4v4H8zM13 10h4v4h-4zM7 16h4v4H7z',
  port:'M12 2v5m0 10v5M2 12h5m10 0h5M4.5 12a7.5 7.5 0 1 1 15 0 7.5 7.5 0 1 1-15 0Zm6.5 0a1 1 0 1 1 2 0 1 1 0 1 1-2 0',
  undo:'M9 5 4 10l5 5M5 10h9a6 6 0 0 1 6 6v3',
  redo:'m15 5 5 5-5 5m4-5h-9a6 6 0 0 0-6 6v3',
  enter:'M10 4h8a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-8M3 12h12m-5-5 5 5-5 5',
  arm:'M3 21h15M5 21v-3h7v3m-6-3 1-6m3 0 1 6M6 9a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0Zm1-2 8-4 2 3-6 4m6-5 2 2m-2 3 2-3 3 1m-5 2 2 2',
  run:'m8 4 12 8-12 8V4ZM4 7v10',
  help:'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0ZM9.5 9a2.5 2.5 0 1 1 4 2c-1.2.8-1.5 1.3-1.5 2.4m0 3v.2',
  search:'M4 10a6.5 6.5 0 1 0 13 0 6.5 6.5 0 1 0-13 0Zm11 5 5 5',
  new:'M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10l-7-7Zm0 0v7h7m-8 2v6m-3-3h6',
  plus:'M12 4v16M4 12h16',
  copy:'M10 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM4 16a2 2 0 0 1-1-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 1',
  trash:'M3 6h18M9 6V3h6v3M5 6l1 14h12l1-14M10 10v6m4-6v6',
  upload:'M12 15V3m-5 5 5-5 5 5M4 15v5h16v-5',
  download:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  close:'M6 6l12 12M18 6 6 18',
  check:'m4 12 5 5L20 6',
  move:'M3 12h18M12 3v18m-3-15 3-3 3 3m0 12-3 3-3-3m-3-3-3-3 3-3m12 0 3 3-3 3',
  axis:'M12 3v11l-8 5m8-5 8 5M9 6l3-3 3 3M4 15v4l4 1m12-5v4l-4 1',
  rotate:'M16 4a9 9 0 1 0 5 9m-4-3 4-4v5h-5m5 0-5-6M9 12a3 3 0 1 0 6 0 3 3 0 0 0-6 0',
  select:'M9 4H4v5m0 6v5h5M15 4h5v5m-8 3v8l3-2 3 3 2-2-3-3 3-2-8-2Z',
  ruler:'M3 16 16 3l5 5-13 13-5-5Zm4-4 2 2m1-5 3 3m0-6 2 2',
  dock:'M9 5v14m6-14v14M3 8h6v8H3m18-8h-6v8h6M9 12h6',
  split:'M8 5v14m8-14v14M3 9h5v6H3m18-6h-5v6h5m-9-9v3m0 3v1m0 3v3'
}
export function buildIcon(name:string){
  return '<svg class="build-icon" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[name]+'"/></svg>'
}
export function buildIcons(){
  for(const node of document.querySelectorAll<HTMLElement>('[data-build-icon]')){
    node.insertAdjacentHTML('afterbegin',buildIcon(node.dataset.buildIcon!))
  }
}
