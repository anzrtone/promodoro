/** A friends avatar (Pomo in an outfit, or an emoji, on a colour) and the picker for your own. */
import { useState } from 'react';
import { AVATAR_COLORS, AVATAR_PICTURES, avatarId, avatarParts, readAvatar } from '@/circles/avatars';
import { setAvatar } from '@/circles';
import { toast } from '@/features/toasts';
import { Pomo } from './Pomo';
import { cx, Sheet } from './ui';

export function Avatar({ id, size = 32, className, title }: { id: string; size?: number; className?: string; title?: string }) {
  const a = readAvatar(id);
  return (
    <span
      className={cx('relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-rule', className)}
      style={{ width: size, height: size, background: a.color }}
      title={title}
      aria-hidden={title ? undefined : true}
    >
      {a.kind === 'pomo' ? (
        <Pomo still framing="face" mood="happy" size={size} accessory={a.outfit} className="pointer-events-none" title={title ?? 'Pomo'} />
      ) : (
        <span className="select-none leading-none" style={{ fontSize: size * 0.58 }}>
          {a.emoji}
        </span>
      )}
    </span>
  );
}

export function AvatarPicker({ open, onClose, current }: { open: boolean; onClose: () => void; current: string }) {
  const parts = avatarParts(current);
  const [color, setColor] = useState(parts.color);
  const pick = (picture: string, c = color) =>
    void setAvatar(avatarId(picture, c)).catch((err) => toast({ text: err instanceof Error ? err.message : String(err) }));
  return (
    <Sheet open={open} onClose={onClose} title="Your avatar">
      <p className="mb-3 text-sm text-ink/65">What your circles and week cards show next to your name. Every outfit is free here.</p>
      <span className="label">Colour</span>
      <div className="mb-4 flex flex-wrap gap-2">
        {AVATAR_COLORS.map((hex, i) => (
          <button
            key={hex}
            className={cx('h-8 w-8 rounded-full border-2', i === color ? 'border-tomato' : 'border-rule')}
            style={{ background: hex }}
            aria-label={`Colour ${i + 1}`}
            onClick={() => {
              setColor(i);
              pick(parts.picture, i);
            }}
          />
        ))}
      </div>
      <span className="label">Picture</span>
      <div className="grid grid-cols-5 gap-2 sm:grid-cols-6">
        {AVATAR_PICTURES.map((p) => (
          <button
            key={p}
            className={cx('flex items-center justify-center rounded-note border-2 p-1.5', p === parts.picture ? 'border-tomato' : 'border-transparent hover:border-rule')}
            onClick={() => pick(p)}
            aria-label={p.replace('pomo-', 'Pomo with ').replace(/^pomo$/, 'Pomo')}
          >
            <Avatar id={avatarId(p, color)} size={48} />
          </button>
        ))}
      </div>
    </Sheet>
  );
}

/** Your avatar as a button that opens the picker. */
export function MyAvatarButton({ id, size = 40 }: { id: string; size?: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="rounded-full transition hover:scale-105" onClick={() => setOpen(true)} aria-label="Change your avatar" title="Change your avatar">
        <Avatar id={id} size={size} />
      </button>
      <AvatarPicker open={open} onClose={() => setOpen(false)} current={id} />
    </>
  );
}
