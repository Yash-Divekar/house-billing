// Full-screen meter capture: camera → AI reads → check or type → confirm. Used by the Walk, move-in and move-out.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Reading, Unit } from '../../../shared/model';
import { type CapturedReading, saveReading } from '../api/actions';
import { aiOn, dropShot, patchShot, shots, takeShot, typeReading } from '../api/shots';
import { db, loadPhoto, uid, write } from '../api/store';
import { isUnusual, latestReading, readingCheck } from '../domain/billing';
import { formatInr } from '../domain/messages';
import { Button, Sheet, inr, toast } from './components';
import { Icon } from './icons';
import { compressImage } from './photo';

interface Step {
  /** Where the photo and number wait until confirmed. */
  shotKey: string;
  readingId: string;
  title: string;
  sub: string;
  /** The number this one can't be below. */
  last: number | null;
  /** Average units a month, to question a number far above it. */
  usual?: number | null;
  /** Unit Rate, to show the cost. */
  rate?: number;
  /** A reading already confirmed here. */
  existing?: Reading;
  save: (c: CapturedReading) => Promise<unknown>;
  done: () => void;
}

export function Capture(p: Step & {
  unit: Unit;
  onClose: () => void;
  /** Walk only: progress bar, "1 of 9", ways to skip, and moving on while the AI reads. */
  progress?: ComponentChildren;
  corner?: ComponentChildren;
  skips?: { title: string; text: string; onClick: () => unknown }[];
  onLater?: () => void;
}) {
  const [swap, setSwap] = useState<{ part: 'old' | 'new'; old: string; new: string } | null>(null);
  const [more, setMore] = useState(false);
  const [retake, setRetake] = useState('');
  const [zoom, setZoom] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const camera = useCamera();

  /** A replaced meter needs two more numbers first: the old meter's last and the new meter's first. */
  const step: Step = !swap ? p : {
    shotKey: `swap:${swap[swap.part]}`,
    readingId: swap[swap.part],
    title: swap.part === 'old' ? 'Old meter' : 'New meter',
    sub: swap.part === 'old' ? 'Its last number' : 'Its first number',
    last: swap.part === 'old' ? (latestReading(db.value.Readings, p.unit.id)?.value ?? null) : null,
    usual: swap.part === 'old' ? p.usual : undefined,
    save: (captured) => saveReading({ id: swap[swap.part], unitId: p.unit.id, kind: swap.part === 'old' ? 'meter_final' : 'meter_start', captured }),
    done: () => {
      if (swap.part === 'old') return setSwap({ ...swap, part: 'new' });
      setSwap(null);
      toast('New meter saved. Now the current number');
    },
  };

  const shot = shots.value[step.shotKey];
  const shooting = !shot && (!step.existing || retake === step.shotKey);
  const savedPhoto = usePhoto(shooting || shot ? undefined : step.existing);
  const photo = shot ? shot.photo : savedPhoto;

  async function shoot(source: ImageBitmapSource) {
    const image = await compressImage(source);
    setRetake('');
    takeShot(step.shotKey, step.readingId, image);
  }
  const choice = (title: string, text: string, onClick: () => unknown) => (
    <button class="choice" onClick={async () => {
      setMore(false);
      try {
        await onClick();
      } catch (e) {
        toast(e instanceof Error ? e.message : String(e));
      }
    }}><b>{title}</b>{text}</button>
  );

  return (
    <div class="walk">
      {p.progress}
      <div class="walk-top">
        <button class="icon" aria-label="Close" onClick={p.onClose}><Icon name="close" /></button>
        <div><b>{step.title}</b><small>{step.sub}</small></div>
        {!swap && p.corner}
      </div>
      <div class="cam">
        <video ref={camera.video} autoPlay muted playsInline onLoadedData={camera.started} />
        {shooting ? (
          <>
            {camera.state === 'on' && <div class="frame" />}
            {camera.state === 'off' && <p class="off">The camera isn’t available here. The round button opens your phone’s camera app.</p>}
            {step.last !== null && <p class="hint">Last reading {step.last}</p>}
          </>
        ) : photo ? (
          <button class="photo" aria-label="See the whole photo" onClick={() => setZoom(true)}><img src={photo} alt="Meter" /></button>
        ) : (
          <div class="photo none">No photo</div>
        )}
      </div>

      {shooting ? (
        <div class="shoot">
          <div>{camera.light !== null && <button class="chip" aria-pressed={camera.light} onClick={camera.toggleLight}>Light {camera.light ? 'on' : 'off'}</button>}</div>
          <button class="shutter" aria-label="Take photo" onClick={() => (camera.state === 'on' ? shoot(camera.video.current!).catch(() => toast('The photo didn’t work. Try again')) : file.current!.click())} />
          <div>
            <button class="chip" aria-pressed={aiOn()} onClick={() => write('Settings', [{ key: 'ai_reading', value: aiOn() ? 'off' : 'on' }])}>AI {aiOn() ? 'on' : 'off'}</button>
            {!swap && <button class="chip" onClick={() => setMore(true)}>{p.skips ? 'Skip' : 'More'}</button>}
          </div>
        </div>
      ) : (
        <Check key={`${step.shotKey} ${shot?.takenAt}`} step={step} onLater={swap ? undefined : p.onLater}
          onRetake={() => { dropShot(step.shotKey); setRetake(step.shotKey); }}
          onSwap={swap ? undefined : () => setSwap({ part: 'old', old: uid(), new: uid() })}
          onSkip={swap || step.existing || !p.skips ? undefined : () => setMore(true)} />
      )}

      <input ref={file} type="file" accept="image/*" capture="environment" hidden onChange={(e) => {
        const picked = e.currentTarget.files?.[0];
        if (picked) shoot(picked).catch(() => toast('That photo couldn’t be opened'));
        e.currentTarget.value = '';
      }} />
      {more && (
        <Sheet title={p.skips ? `Skip ${p.unit.name}?` : p.unit.name} onClose={() => setMore(false)}>
          <div class="stack">
            {p.skips?.map((s) => choice(s.title, s.text, s.onClick))}
            {p.skips && <h2 class="head" style="padding:8px 0 0">Or</h2>}
            {!shot && choice('Type the number', 'Without a photo', () => typeReading(p.shotKey, p.readingId, null))}
            {choice('The meter was replaced', 'Records the old and the new meter', () => setSwap({ part: 'old', old: uid(), new: uid() }))}
            <Button kind="text" onClick={() => setMore(false)}>Cancel</Button>
          </div>
        </Sheet>
      )}
      {zoom && photo && <Sheet title={step.title} onClose={() => setZoom(false)}><img src={photo} alt="Meter" /><div class="stack"><Button kind="quiet" onClick={() => setZoom(false)}>Close</Button></div></Sheet>}
    </div>
  );
}

/** The number under the photo: waiting for the AI, to be checked, being typed, or already confirmed. */
function Check({ step, onLater, onRetake, onSwap, onSkip }: { step: Step; onLater?: () => void; onRetake: () => void; onSwap?: () => void; onSkip?: () => void }) {
  const shot = shots.value[step.shotKey];
  const [editing, setEditing] = useState(false);
  const reading = shot?.status === 'reading';
  const typing = shot?.status === 'typed' || (!!shot && editing);
  const value = shot ? shot.value : step.existing!.value;
  const lower = value !== null && readingCheck(step.last, value) === 'lower';
  const units = value !== null && step.last !== null && !lower ? value - step.last : null;
  const odd = !!shot && units !== null && isUnusual(units, step.usual ?? null);

  function key(k: string) {
    const s = value === null ? '' : String(value);
    const next = k === 'Clear' ? '' : k === '⌫' ? s.slice(0, -1) : `${s}${k}`.slice(0, 7);
    patchShot(step.shotKey, { value: next === '' ? null : Number(next) });
  }
  async function confirm() {
    await step.save({ value: value!, photo: shot.photo, fileId: shot.fileId, aiValue: shot.aiValue });
    navigator.vibrate?.(20);
    dropShot(step.shotKey);
    step.done();
  }

  const digits = value === null ? '' : String(value);
  return (
    <div class="check">
      <div class="split">
        {reading ? <div class="value wait" /> : <p class="value" aria-live="polite"><i>{'0'.repeat(Math.max(5 - digits.length, 0))}</i>{digits}</p>}
        {reading ? <p class="right soft" role="status">Reading<br />the photo</p>
          : units !== null ? <p class="right"><b>{formatInr(units)} units</b><br /><span class="soft">{step.rate ? inr(Math.round(units * step.rate)) : `Last reading ${step.last}`}</span></p>
            : step.last !== null && <p class="right soft">Last reading<br />{step.last}</p>}
      </div>
      {value === null && !reading && <p class="soft">{shot?.note ? `${shot.note.replace(/\.$/, '')}. ` : ''}{shot?.note.includes('Type the number') ? '' : 'Type the number on the meter.'}</p>}
      {lower && <p class="warn" role="alert">Lower than the last reading, {step.last}. Check it{onSwap ? <>, or <button onClick={onSwap}>was the meter replaced?</button></> : '.'}</p>}
      {odd && <p class="warn" role="alert">{formatInr(units!)} units is far above the usual{step.usual != null ? ` ${Math.round(step.usual)}` : ''}.</p>}
      {typing && (
        <div class="pad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Clear', '0', '⌫'].map((k) => (
            <button class={k === 'Clear' ? 'word' : ''} aria-label={k === '⌫' ? 'Delete' : undefined} onClick={() => key(k)}>{k}</button>
          ))}
        </div>
      )}
      <div class="acts">
        <Button kind="quiet" onClick={onRetake}>{shot && !shot.photo ? 'Photo' : 'Retake'}</Button>
        {!shot ? (
          <><Button kind="quiet" onClick={() => typeReading(step.shotKey, step.readingId, value)}>Edit</Button><Button onClick={step.done}>Next</Button></>
        ) : reading ? (
          <><Button kind="quiet" onClick={() => patchShot(step.shotKey, { status: 'typed' })}>Type</Button><Button disabled={!onLater} onClick={onLater}>{onLater ? 'Check later' : 'Reading'}</Button></>
        ) : (
          <>
            {typing && onSkip ? <Button kind="quiet" onClick={onSkip}>Skip</Button> : <Button kind="quiet" disabled={typing} onClick={() => setEditing(true)}>Edit</Button>}
            <Button disabled={value === null || lower} onClick={confirm}>{odd ? 'It’s correct' : 'Confirm'}</Button>
          </>
        )}
      </div>
    </div>
  );
}

/** The saved photo of a reading: from the phone if it's still there, else from Drive. */
export function usePhoto(reading: Reading | undefined): string | null {
  const [photo, setPhoto] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    setPhoto(null);
    if (reading) void loadPhoto(reading.id, reading.photo_file_id).then((p) => gone || setPhoto(p));
    return () => {
      gone = true;
    };
  }, [reading?.id, reading?.photo_file_id]);
  return photo;
}

/** Rear camera, running while the screen is open and visible. `light` is null when the phone has no controllable light. */
function useCamera() {
  const video = useRef<HTMLVideoElement>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  const [state, setState] = useState<'starting' | 'on' | 'off'>('starting');
  const [light, setLight] = useState<boolean | null>(null);

  useEffect(() => {
    let run = 0;
    const stop = () => {
      run++;
      track.current?.stop();
      track.current = null;
    };
    const start = async () => {
      const mine = ++run;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
        if (mine !== run) return stream.getTracks().forEach((t) => t.stop());
        track.current = stream.getVideoTracks()[0];
        video.current!.srcObject = stream;
        setLight('torch' in (track.current.getCapabilities?.() ?? {}) ? false : null);
      } catch {
        if (mine === run) setState('off');
      }
    };
    const onVisibility = () => {
      stop();
      setState('starting');
      if (document.visibilityState === 'visible') void start();
    };
    void start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      stop();
    };
  }, []);

  return {
    video,
    state,
    light,
    started: () => setState('on'),
    toggleLight: () => {
      track.current?.applyConstraints({ advanced: [{ torch: !light } as MediaTrackConstraintSet] })
        .then(() => setLight(!light), () => toast('The light didn’t switch'));
    },
  };
}
