import { useEffect, useMemo, useRef, useState } from "react";
import type { MapBuild, TextureId } from "@/lib/map-builder/document";
import { STAMPS, STAMP_CATEGORIES, type StampCategory } from "@/lib/map-builder/stamp-catalog";
import { drawStamp } from "@/lib/map-builder/stamps";
import { TEXTURE_NAMES, textureTile } from "@/lib/map-builder/textures";

/** A texture swatch, drawn from its tile. */
export function TextureSwatches({ textures, value, onChange, seed, label }: { textures: TextureId[]; value: TextureId; onChange: (t: TextureId) => void; seed: number; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="map-builder-swatches">
      {textures.map((t) => (
        <button key={t} type="button" role="radio" aria-checked={value === t} title={TEXTURE_NAMES[t]} onClick={() => onChange(t)}>
          <Swatch texture={t} seed={seed} />
          <span>{TEXTURE_NAMES[t]}</span>
        </button>
      ))}
    </div>
  );
}
function Swatch({ texture, seed }: { texture: TextureId; seed: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const g = c.getContext("2d")!;
    g.drawImage(textureTile(texture, seed), 0, 0, 256, 256, 0, 0, c.width, c.height);
  }, [texture, seed]);
  return <canvas ref={ref} width={44} height={44} aria-hidden="true" />;
}

function StampPreview({ id, seed }: { id: string; seed: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const g = c.getContext("2d")!;
    g.clearRect(0, 0, c.width, c.height);
    g.save();
    g.translate(c.width / 2, c.height / 2);
    drawStamp(g, id, c.width * 0.8, seed);
    g.restore();
  }, [id, seed]);
  return <canvas ref={ref} width={52} height={52} aria-hidden="true" />;
}

/** The stamp library: categories, a search, and previews. */
export function StampLibrary({ build, value, onChange }: { build: MapBuild; value: string; onChange: (id: string) => void }) {
  const first: StampCategory = build.kind === "battle" ? "Nature" : "Terrain",
    [category, setCategory] = useState<StampCategory | "All">(first),
    [query, setQuery] = useState("");
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return STAMPS.filter((s) => (q ? s.name.toLowerCase().includes(q) : category === "All" || s.category === category)).sort(
      (a, b) => Number(b.kind === build.kind || b.kind === "both") - Number(a.kind === build.kind || a.kind === "both"),
    );
  }, [category, query, build.kind]);
  return (
    <div className="map-builder-stamps">
      <input aria-label="Search stamps" placeholder="Search stamps" value={query} onChange={(e) => setQuery(e.target.value)} />
      {!query && (
        <div role="tablist" aria-label="Stamp groups" className="map-builder-chips">
          {(["All", ...STAMP_CATEGORIES] as const).map((c) => (
            <button key={c} type="button" role="tab" aria-selected={category === c} onClick={() => setCategory(c)}>
              {c}
            </button>
          ))}
        </div>
      )}
      <div role="radiogroup" aria-label="Stamps" className="map-builder-stamp-grid">
        {list.map((s) => (
          <button key={s.id} type="button" role="radio" aria-checked={value === s.id} title={s.name} onClick={() => onChange(s.id)}>
            <StampPreview id={s.id} seed={build.seed} />
            <span>{s.name}</span>
          </button>
        ))}
      </div>
      {(category === "Symbols" || category === "All" || query) && (
        <p className="map-builder-credit">
          Symbols: <a href="https://game-icons.net" target="_blank" rel="noreferrer">game-icons.net</a> by Lorc, Delapouite and contributors, CC BY 3.0.
        </p>
      )}
    </div>
  );
}
