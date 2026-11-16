import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ImagePlus } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import {
  ConfirmDialog,
  Dialog,
  DialogClose,
  DialogContent,
} from '@/components/ui/dialog';
import { Avatar } from '@/components/ui/misc';

/**
 * Add, change or remove a profile photo [ID cards]. The person crops a
 * square (drag to move, slider to zoom, arrow keys too); the browser
 * redraws it as an 800px JPEG, which also leaves out hidden phone data.
 */
const VIEW = 256;
const OUT = 800;
const MAX_INPUT = 15 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

interface Crop {
  zoom: number;
  x: number;
  y: number;
}

/** Keep the image covering the square. */
const clamp = (img: HTMLImageElement, c: Crop): Crop => {
  const scale = Math.max(VIEW / img.naturalWidth, VIEW / img.naturalHeight) * c.zoom;
  const w = img.naturalWidth * scale;
  const h = img.naturalHeight * scale;
  return {
    zoom: c.zoom,
    x: Math.min(0, Math.max(VIEW - w, c.x)),
    y: Math.min(0, Math.max(VIEW - h, c.y)),
  };
};

const scaleOf = (img: HTMLImageElement, zoom: number) =>
  Math.max(VIEW / img.naturalWidth, VIEW / img.naturalHeight) * zoom;

const centred = (img: HTMLImageElement): Crop => {
  const s = scaleOf(img, 1);
  return {
    zoom: 1,
    x: (VIEW - img.naturalWidth * s) / 2,
    // Faces sit in the upper part of most portraits
    y: Math.min(0, (VIEW - img.naturalHeight * s) / 3),
  };
};

const toJpeg = (img: HTMLImageElement, c: Crop): Promise<Blob> => {
  const s = scaleOf(img, c.zoom);
  const canvas = document.createElement('canvas');
  canvas.width = OUT;
  canvas.height = OUT;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, OUT, OUT);
  ctx.drawImage(img, -c.x / s, -c.y / s, VIEW / s, VIEW / s, 0, 0, OUT, OUT);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Couldn’t prepare the photo'))),
      'image/jpeg',
      0.9,
    ),
  );
};

export const PhotoDialog = ({
  open,
  onOpenChange,
  person,
  self,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  person: { _id: string; name: string; photoVersion?: number | null };
  /** The signed-in person's own photo */
  self?: boolean;
}) => {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [crop, setCrop] = useState<Crop>({ zoom: 1, x: 0, y: 0 });
  const [removing, setRemoving] = useState(false);
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const endpoint = self ? '/people/me/photo' : `/people/${person._id}/photo`;

  // Start fresh each time it opens; free the preview when done
  useEffect(() => {
    if (!open) {
      setSrc(null);
      setImg(null);
    }
  }, [open]);
  useEffect(() => () => void (src && URL.revokeObjectURL(src)), [src]);

  const done = (message: string) => {
    // A new photo shows up everywhere: the top bar, lists, the ID card
    void qc.invalidateQueries();
    toast.success(message);
    onOpenChange(false);
  };

  const save = useMutation({
    mutationFn: async () => {
      const body = new FormData();
      body.append('photo', await toJpeg(img!, crop), 'photo.jpg');
      return api.put(endpoint, body);
    },
    onSuccess: () => done('Photo saved'),
    onError: (e) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: () => api.delete(endpoint),
    onSuccess: () => {
      setRemoving(false);
      done('Photo removed');
    },
    onError: (e) => toast.error(e.message),
  });

  const choose = (file: File | undefined) => {
    if (!file) return;
    if (!TYPES.includes(file.type)) return toast.error('Choose a JPG, PNG or WebP photo');
    if (file.size > MAX_INPUT) return toast.error('That photo is too large (max 15 MB)');
    const url = URL.createObjectURL(file);
    const el = new Image();
    el.onload = () => {
      setSrc(url);
      setImg(el);
      setCrop(centred(el));
    };
    el.onerror = () => toast.error('That file couldn’t be opened as a photo');
    el.src = url;
  };

  const move = (dx: number, dy: number) =>
    img && setCrop((c) => clamp(img, { ...c, x: c.x + dx, y: c.y + dy }));

  const zoomTo = (zoom: number) => {
    if (!img) return;
    setCrop((c) => {
      // Zoom around the centre of the square
      const before = scaleOf(img, c.zoom);
      const after = scaleOf(img, zoom);
      const cx = (VIEW / 2 - c.x) / before;
      const cy = (VIEW / 2 - c.y) / before;
      return clamp(img, { zoom, x: VIEW / 2 - cx * after, y: VIEW / 2 - cy * after });
    });
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { px: e.clientX, py: e.clientY, x: crop.x, y: crop.y };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || !img) return;
    setCrop((c) =>
      clamp(img, { ...c, x: d.x + e.clientX - d.px, y: d.y + e.clientY - d.py }),
    );
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 24 : 8;
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    if (delta[e.key]) {
      e.preventDefault();
      move(...delta[e.key]);
    }
  };

  const s = img ? scaleOf(img, crop.zoom) : 1;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          title={self ? 'Your photo' : `Photo for ${person.name}`}
          description={
            img
              ? 'Drag to place the face in the middle, and zoom if needed.'
              : 'Used on the ID card and next to the name across the app. A clear, recent photo of the face works best.'
          }
          footer={
            img ? (
              <>
                <Button onClick={() => input.current?.click()}>Choose another</Button>
                <Button
                  variant="primary"
                  loading={save.isPending}
                  onClick={() => save.mutate()}
                >
                  Save photo
                </Button>
              </>
            ) : (
              <>
                <DialogClose asChild>
                  <Button>Cancel</Button>
                </DialogClose>
                <Button variant="primary" onClick={() => input.current?.click()}>
                  <ImagePlus />
                  {person.photoVersion ? 'Choose a new photo' : 'Choose a photo'}
                </Button>
              </>
            )
          }
        >
          <input
            ref={input}
            type="file"
            accept={TYPES.join(',')}
            className="sr-only"
            tabIndex={-1}
            aria-label="Photo file"
            onChange={(e) => {
              choose(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          {img && src ? (
            <div className="flex flex-col items-center gap-4">
              <div
                role="group"
                aria-label="Photo position. Use the arrow keys to move it."
                tabIndex={0}
                onKeyDown={onKeyDown}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={() => (drag.current = null)}
                onPointerCancel={() => (drag.current = null)}
                className="relative cursor-grab touch-none overflow-hidden rounded-2xl bg-surface-2 outline-none focus-visible:ring-2 focus-visible:ring-adire active:cursor-grabbing"
                style={{ width: VIEW, height: VIEW }}
              >
                <img
                  src={src}
                  alt=""
                  draggable={false}
                  className="pointer-events-none absolute max-w-none select-none"
                  style={{
                    left: crop.x,
                    top: crop.y,
                    width: img.naturalWidth * s,
                    height: img.naturalHeight * s,
                  }}
                />
                {/* Where the round avatar will cut */}
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_999px_rgb(0_0_0/0.28)]"
                />
              </div>
              <label className="flex w-full max-w-64 items-center gap-3 text-sm text-muted">
                Zoom
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={0.01}
                  value={crop.zoom}
                  onChange={(e) => zoomTo(Number(e.target.value))}
                  className="flex-1 accent-[var(--adire)]"
                />
              </label>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4 py-2">
              <Avatar
                name={person.name}
                size={128}
                photo={{ id: person._id, version: person.photoVersion }}
              />
              {person.photoVersion ? (
                <button
                  type="button"
                  className="text-sm font-[560] text-absent hover:underline"
                  onClick={() => setRemoving(true)}
                >
                  Remove photo
                </button>
              ) : null}
            </div>
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title="Remove the photo?"
        description="Initials show instead, and the ID card will need reissuing."
        confirmLabel="Remove photo"
        danger
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </>
  );
};
