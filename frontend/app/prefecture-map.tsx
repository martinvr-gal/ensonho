"use client";

import japan from "@svg-maps/japan";
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import type { Locale, supportedLocales } from "./i18n";

type Content = (typeof supportedLocales)[Locale];
const locations: { id: string; name: string; path: string }[] = japan.locations;

const prefectureDisplayNames: Record<string, string> = {
  Hokkaido: "Hokkaidō",
  Tokyo: "Tōkyō",
  Kyoto: "Kyōto",
  Osaka: "Ōsaka",
  Hyogo: "Hyōgo",
  Kochi: "Kōchi",
  Oita: "Ōita",
};

function displayPrefecture(name: string) {
  return prefectureDisplayNames[name] || name;
}

const regions = [
  { id: "hokkaido", name: "Hokkaidō", prefectures: ["Hokkaido"] },
  { id: "tohoku", name: "Tōhoku", prefectures: ["Aomori", "Iwate", "Miyagi", "Akita", "Yamagata", "Fukushima"] },
  { id: "kanto", name: "Kantō", prefectures: ["Ibaraki", "Tochigi", "Gunma", "Saitama", "Chiba", "Tokyo", "Kanagawa"] },
  { id: "chubu", name: "Chūbu", prefectures: ["Niigata", "Toyama", "Ishikawa", "Fukui", "Yamanashi", "Nagano", "Gifu", "Shizuoka", "Aichi"] },
  { id: "kansai", name: "Kansai", prefectures: ["Mie", "Shiga", "Kyoto", "Osaka", "Hyogo", "Nara", "Wakayama"] },
  { id: "chugoku", name: "Chūgoku", prefectures: ["Tottori", "Shimane", "Okayama", "Hiroshima", "Yamaguchi"] },
  { id: "shikoku", name: "Shikoku", prefectures: ["Tokushima", "Kagawa", "Ehime", "Kochi"] },
  { id: "kyushu", name: "Kyūshū", prefectures: ["Fukuoka", "Saga", "Nagasaki", "Kumamoto", "Oita", "Miyazaki", "Kagoshima"] },
  { id: "okinawa", name: "Okinawa", prefectures: ["Okinawa"] },
] as const;

function keyboardActivate(event: KeyboardEvent<SVGElement>, action: () => void) {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    action();
  }
}

function regionViewBox(box: DOMRect) {
  const aspect = 438 / 516;
  const width = Math.max(box.width * 1.18, box.height * 1.18 * aspect, 30);
  const height = width / aspect;
  return `${box.x + box.width / 2 - width / 2} ${box.y + box.height / 2 - height / 2} ${width} ${height}`;
}

export function PrefectureMap({ content, selected, initialPrefectureView = false, onSelect }: {
  content: Content;
  selected: string;
  initialPrefectureView?: boolean;
  onSelect: (prefecture: string) => void;
}) {
  const [activeRegion, setActiveRegion] = useState<string | null>(null);
  const [viewBox, setViewBox] = useState(japan.viewBox);
  const [hovered, setHovered] = useState("");
  const [focusedPrefecture, setFocusedPrefecture] = useState("");
  const [regionBox, setRegionBox] = useState(japan.viewBox);
  const svgRef = useRef<SVGSVGElement>(null);
  const initialSelected = useRef(selected);
  const active = regions.find((region) => region.id === activeRegion);
  const backToRegion = !!focusedPrefecture && !!active && active.prefectures.length > 1;

  useLayoutEffect(() => {
    if (!initialPrefectureView) return;
    const location = locations.find((item) => item.name.toLowerCase() === initialSelected.current.trim().toLowerCase());
    const region = regions.find((item) => location && (item.prefectures as readonly string[]).includes(location.name));
    const group = region && svgRef.current?.querySelector<SVGGElement>(`[data-region="${region.id}"]`);
    const path = location && group?.querySelector<SVGPathElement>(`[data-prefecture="${location.id}"]`);
    if (location && region && group && path) {
      setRegionBox(regionViewBox(group.getBBox()));
      setViewBox(regionViewBox(path.getBBox()));
      setActiveRegion(region.id);
      setFocusedPrefecture(location.name);
    }
  }, [initialPrefectureView]);

  function openRegion(region: (typeof regions)[number], element: SVGGElement) {
    if (region.prefectures.length === 1) {
      onSelect(region.prefectures[0]);
      return;
    }
    setViewBox(regionViewBox(element.getBBox()));
    setActiveRegion(region.id);
    setFocusedPrefecture("");
    setHovered("");
  }

  return <section className="prefecture-map" aria-labelledby="prefecture-map-title">
    <div>
      <p className="prefecture-map-eyebrow">{content.mapEyebrow}</p>
      <h2 id="prefecture-map-title">{focusedPrefecture ? displayPrefecture(focusedPrefecture) : active?.name || content.mapTitle}</h2>
      <p className="prefecture-map-help">{active ? content.mapPrefectureHelp : content.mapHelp}</p>
      {active && <button className="prefecture-map-back" type="button" aria-label={backToRegion ? content.mapBackRegion : content.mapBack} title={backToRegion ? content.mapBackRegion : content.mapBack} onClick={() => {
        if (backToRegion) {
          setFocusedPrefecture(""); setViewBox(regionBox);
        } else {
          setFocusedPrefecture(""); setActiveRegion(null); setViewBox(japan.viewBox);
        }
        setHovered("");
      }}>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M19 12H5M12 19l-7-7 7-7" />
        </svg>
      </button>}
    </div>
    <p className="prefecture-map-current" aria-live="polite">{hovered || "\u00a0"}</p>
    <svg ref={svgRef} className="prefecture-map-svg" viewBox={viewBox} role="group" aria-label={focusedPrefecture ? displayPrefecture(focusedPrefecture) : active?.name || content.mapTitle}>
      {regions.filter((region) => !active || region.id === active.id).map((region) =>
        <g key={region.id} className="prefecture-map-group" data-region={region.id}
          role={active ? undefined : "button"} tabIndex={active ? undefined : 0}
          aria-label={active ? undefined : `${region.prefectures.length === 1 ? content.mapSearch : content.mapOpenRegion} ${region.name}`}
          onMouseEnter={() => { if (!active) setHovered(region.name); }}
          onMouseLeave={() => setHovered("")}
          onFocus={() => { if (!active) setHovered(region.name); }}
          onBlur={() => setHovered("")}
          onClick={(event) => { if (!active) openRegion(region, event.currentTarget); }}
          onKeyDown={(event) => {
            if (!active) keyboardActivate(event, () => openRegion(region, event.currentTarget));
          }}>
          {!active && <title>{region.name}</title>}
          {!active && region.id === "okinawa" && <ellipse className="prefecture-map-highlight" cx="63" cy="468" rx="68" ry="52" />}
          {locations.filter((location) => (region.prefectures as readonly string[]).includes(location.name) && (!focusedPrefecture || location.name === focusedPrefecture)).map((location) =>
            <path key={location.id} d={location.path} className="prefecture-map-region" data-prefecture={location.id}
              data-selected={selected.trim().toLowerCase() === location.name.toLowerCase()}
              role={active ? "button" : undefined} tabIndex={active ? 0 : undefined}
              aria-label={active ? `${content.mapSearch} ${displayPrefecture(location.name)}` : undefined}
              onMouseEnter={() => { if (active) setHovered(displayPrefecture(location.name)); }}
              onMouseLeave={() => { if (active) setHovered(""); }}
              onFocus={() => { if (active) setHovered(displayPrefecture(location.name)); }}
              onBlur={() => { if (active) setHovered(""); }}
              onClick={() => { if (active) onSelect(location.name); }}
              onKeyDown={(event) => { if (active) keyboardActivate(event, () => onSelect(location.name)); }}>
              {active && <title>{displayPrefecture(location.name)}</title>}
            </path>)}
        </g>)}
    </svg>
    <p className="prefecture-map-credit">
      {content.mapCredit} <a href="https://github.com/VictorCazanave/svg-maps/tree/master/packages/japan" target="_blank" rel="noopener noreferrer">@svg-maps/japan</a>, <a href="https://mapsvg.com/maps/japan" target="_blank" rel="noopener noreferrer">MapSVG</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>
    </p>
  </section>;
}
