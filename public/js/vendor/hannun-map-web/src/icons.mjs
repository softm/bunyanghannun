// Semantic icons, authored static paths only; caller supplies the accessible label.
const paths={
 check:'M4 12l5 5L20 5',trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
 mic:"M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0ZM5 10v1a7 7 0 0 0 14 0v-1M12 18v4M8 22h8",
 cards:'M3 3h6v6H3zM13 3h6v6h-6zM3 13h6v6H3zM13 13h6v6h-6z',rows:'M3 4h5v5H3zM11 5h9M11 8h6M3 13h5v5H3zM11 14h9M11 17h6',compact:'M3 5h17M3 11h17M3 17h17',compare:'M3 4h7v16H3zM14 4h7v16h-7z',
 menu:'M4 6h16M4 12h16M4 18h16',list:'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
 map:'m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Zm6-3v15m6-12v15',
 search:'m21 21-5-5M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
 filter:'M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6m-6 0v6',
 locate:'M12 2v4m0 12v4M2 12h4m12 0h4M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12Z',
 plus:'M12 5v14M5 12h14',minus:'M5 12h14',layers:'m3 7 9-5 9 5-9 5-9-5Zm0 5 9 5 9-5M3 17l9 5 9-5',
 share:'M6 12l12-7M6 12l12 7M6 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm12-7a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm0 14a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
 refresh:'M20 7v5h-5M4 17v-5h5M20 12a8 8 0 0 0-14-5M4 12a8 8 0 0 0 14 5',
 heart:'M12 21 3.5 12.5C-1.5 7.5 5.5 0 12 6.5 18.5 0 25.5 7.5 20.5 12.5Z',saved:'M6 3h12v18l-6-4-6 4V3Z',more:'M5 12h.01M12 12h.01M19 12h.01',
 close:'m6 6 12 12M18 6 6 18',fit:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
 account:'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-8 9v-2a8 8 0 0 1 16 0v2',
 phone:'M22 16.9v3a2 2 0 0 1-2.2 2 18 18 0 0 1-7.9-2.8 18 18 0 0 1-5.5-5.5 18 18 0 0 1-2.8-7.9A2 2 0 0 1 5.6 3h3a2 2 0 0 1 2 1.7l.6 2.8a2 2 0 0 1-.6 2l-1.3 1.3a14 14 0 0 0 5.9 5.9l1.3-1.3a2 2 0 0 1 2-.6l2.8.6a2 2 0 0 1 .7 1.5Z',
 directions:'m22 2-7 20-4-9-9-4 20-7Z',bed:'M3 18V6m0 8h18v4m-18-5h4V8H5m2 5h14V9h-8v4',users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m7-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm9 10v-2a4 4 0 0 0-3-4m0-12a4 4 0 0 1 0 8',
 price:'M3 6l4 12 5-12 5 12 4-12M2 10h20M2 14h20',info:'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-10v6m0-10h.01',
 report:'M6 3h9l4 4v14H6Zm9 0v5h4M9 12h7m-7 4h7',
 copy:'M8 8h12v12H8zM4 16V4h12',external:'M13 3h8v8m0-8L10 14M19 13v8H3V5h8',
 chevron:'m8 10 4 4 4-4'
}
export function mapIcon(doc,name){
 const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg')
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true')
 svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.9')
 svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round')
 const p=doc.createElementNS(svg.namespaceURI,'path');p.setAttribute('d',paths[name]||paths.more);svg.append(p);return svg
}
