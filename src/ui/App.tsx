import { useEffect, useRef, useState } from "react";
import { Game, type Snapshot } from "../game/game.ts";
import { CarIcon, CoinIcon, HookIcon, PauseIcon, SoundOff, SoundOn } from "./icons.tsx";

const fmt = (n: number) => n.toLocaleString("en-US");

export function App() {
  const stage = useRef<HTMLElement>(null);
  const view = useRef<HTMLCanvasElement>(null);
  const flat = useRef<HTMLCanvasElement>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [s, setS] = useState<Snapshot | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let g: Game;
    try {
      g = new Game(stage.current!, view.current!, flat.current!, setS);
    } catch {
      setFailed(true);
      return;
    }
    setGame(g);
    setS(g.snapshot);
    // Read-only peek at the round for the automated play check. See README.
    if (location.hash === "#debug") Object.assign(window, { gameDebug: g });
    return () => g.destroy();
  }, []);

  const phase = s?.phase ?? "menu";
  const touch = s?.touch ?? false;

  // Edge markers stay clear of the interface, so its real boxes are measured. The hint changes with the round.
  useEffect(() => {
    if (!game || phase !== "play") return;
    const box = stage.current!.getBoundingClientRect();
    game.covered = [...stage.current!.querySelectorAll("[data-cover]")].map((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left - box.left, right: r.right - box.left, top: r.top - box.top, bottom: r.bottom - box.top };
    });
  }, [game, phase, s]);

  useEffect(() => {
    if (phase === "play") stage.current?.focus({ preventScroll: true });
  }, [phase]);

  const inRound = phase === "play" || phase === "pause" || phase === "ending";
  const covered = phase === "pause" || phase === "over";

  return (
    <main ref={stage} className="stage" data-phase={phase} tabIndex={-1} aria-label="Soggy Haul">
      <canvas ref={view} className="view" aria-hidden="true" />
      <canvas ref={flat} className="flat" aria-hidden="true" />

      {s && inRound && (
        <div className="hud" data-cover inert={covered}>
          <div className="plate score">
            <span className="label">Score</span>
            <strong className="number">{fmt(s.score)}</strong>
          </div>
          <Gauge name="Rope" value={`${s.rope} m`} fill={s.rope / 40} kind="rope" low={s.rope <= 6} />
          <Gauge name="Engine water" value={`${Math.round(s.flood * 100)}%`} fill={s.flood} kind="engine" low={s.flood >= 0.6} />
          <dl className="tally" data-cover>
            <Tally name="Coins" count={s.coins} icon={<CoinIcon />} />
            <Tally name="Rescued" count={s.rescued} icon={<CarIcon />} />
          </dl>
        </div>
      )}

      <div className="corner" data-cover inert={covered}>
        {phase === "play" && (
          <button type="button" className="round" aria-label="Pause" onClick={game?.pause}><PauseIcon /></button>
        )}
        {game && (
          <button type="button" className="round" aria-label={s?.muted ? "Turn sound on" : "Mute sound"} onClick={() => {
            game.toggleMute();
            if (phase === "play" && !document.activeElement?.matches(":focus-visible")) stage.current?.focus({ preventScroll: true });
          }}>
            {s?.muted ? <SoundOff /> : <SoundOn />}
          </button>
        )}
      </div>

      <p className="hint" role="status" data-tone={s?.hint?.tone} data-empty={!s?.hint} data-cover={s?.hint ? true : undefined}>{s?.hint?.text ?? ""}</p>

      {s && phase === "play" && (
        <button
          data-cover
          type="button"
          className="hook"
          data-ready={s.cost !== null && s.cost < s.rope}
          onPointerDown={(e) => { e.preventDefault(); game?.hook(); }}
          onClick={(e) => { if (e.detail === 0) game?.hook(); }}
        >
          <HookIcon />
          <span>Hook</span>
          {!touch && <kbd>Space</kbd>}
        </button>
      )}

      {phase === "menu" && (
        <section className="menu">
          <h1>Soggy Haul</h1>
          <div className="card">
            <p className="lead">Hook stuck cars and tow them to the garage before the truck floods or your rope runs out. Grab gold coins on the way.</p>
            {failed ? (
              <p className="error" role="alert">This game needs WebGL. Turn on graphics acceleration in the browser settings, then reload the page.</p>
            ) : (
              <button type="button" className="primary" onClick={game?.start} disabled={!game}>Start</button>
            )}
            <Controls touch={touch} />
            {s && s.best > 0 && <p className="best">Best score <b className="number">{fmt(s.best)}</b></p>}
          </div>
        </section>
      )}

      {phase === "pause" && game && (
        <Dialog title="Paused">
          <Controls touch={touch} />
          <div className="actions">
            <button type="button" className="primary" autoFocus onClick={game.resume}>Resume</button>
            <button type="button" className="secondary" onClick={game.start}>Start over</button>
          </div>
        </Dialog>
      )}

      {phase === "over" && game && s && (
        <Dialog title={s.reason === "flood" ? "The truck flooded" : "Out of rope"}>
          <div className="result">
            <p><span className="label">{s.newBest ? "New best score" : "Score"}</span><strong className="total number">{fmt(s.score)}</strong></p>
            <dl>
              <div><dt>Best score</dt><dd className="number">{fmt(s.best)}</dd></div>
              <div><dt>Cars rescued</dt><dd className="number">{s.rescued}</dd></div>
              <div><dt>Coins collected</dt><dd className="number">{s.coins}</dd></div>
              <div><dt>Most cars in one tow</dt><dd className="number">{s.bestChain}</dd></div>
            </dl>
          </div>
          <p className="tip">{s.reason === "flood"
            ? "Dark water fills the engine. Stop at its edge and throw the hook from there."
            : "Every metre you throw is used up. Drive closer, and pick up floating coils for more rope."}</p>
          <div className="actions">
            <button type="button" className="primary" autoFocus onClick={game.start}>Play again</button>
          </div>
        </Dialog>
      )}
    </main>
  );
}

function Gauge({ name, value, fill, kind, low }: { name: string; value: string; fill: number; kind: string; low: boolean }) {
  return (
    <div className="plate gauge" data-kind={kind} data-low={low}>
      <span className="label">{name}</span>
      <span className="number">{value}{low && <span className="alert" aria-label="Warning">!</span>}</span>
      <span className="track" aria-hidden="true"><span className="fill" style={{ transform: `scaleX(${Math.min(1, Math.max(0, fill))})` }} /></span>
    </div>
  );
}

/** A count for this round. The new number hops once when it changes. */
function Tally({ name, count, icon }: { name: string; count: number; icon: React.ReactNode }) {
  return (
    <div className="plate">
      <dt>{icon}<span className="label">{name}</span></dt>
      <dd key={count} className="number" data-hop={count > 0}>{count}</dd>
    </div>
  );
}

function Controls({ touch }: { touch: boolean }) {
  return touch ? (
    <dl className="controls">
      <div><dt>Drive</dt><dd>Drag anywhere</dd></div>
      <div><dt>Throw hook</dt><dd>Tap Hook</dd></div>
    </dl>
  ) : (
    <dl className="controls">
      <div><dt>Drive</dt><dd>Arrows, WASD, or hold mouse</dd></div>
      <div><dt>Throw hook</dt><dd>Space, or click a car</dd></div>
    </dl>
  );
}

function Dialog({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="veil">
      <section className="card dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
        <h2 id="dialog-title">{title}</h2>
        {children}
      </section>
    </div>
  );
}
