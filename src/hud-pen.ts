// The pen the HUD is drawn with: bright lines and text on a 2D canvas over the picture, each with
// a dark edge under it, so they read against misty sky and pale gravel alike. Its glow is a few
// wide, faint strokes rather than a canvas blur, which would be slow at this size. Adapted from
// Farfall's src/hud-pen.ts by the same author. It knows nothing about this game: a `PenStyle`
// supplies the colours and the typeface, and lengths are in whatever unit the caller has scaled to.

/** What a colour is for; a style gives each one a value. */
export type Role = "ink" | "main" | "water" | "warn" | "plate";

/** The colours and lettering of everything drawn. */
export interface PenStyle
{
    colours: Record<Role, string>;
    /** The colour of the light around lines, or none for flat drawing. */
    glow?: string;
    family: string;
    /** Font weights for figures and headings, and for everything else. */
    strong: number;
    plain: number;
}

/** Adds lines to the path being drawn. */
export type Build = (path: CanvasRenderingContext2D) => void;

/** How a line looks beyond its colour and width. `glow` scales the light around it. */
export interface LineInk
{
    alpha?: number;
    glow?: number;
    cap?: CanvasLineCap;
}

/** How a text looks beyond its size and colour. It glows only when asked; `edge: false` is for text on a plate. */
export interface TextInk
{
    align?: CanvasTextAlign;
    strong?: boolean;
    alpha?: number;
    glow?: boolean;
    edge?: boolean;
}

const edge = "#050a08";
/** The dark edge's width on both sides of a line together. */
const edgeWidth = 2.6;
/** Extra widths of the strokes that add up to the glow, and the strength of each. */
const lineGlow = { widths: [5, 9, 14, 20, 27], alpha: 0.075 };
const textGlow = { widths: [7, 12, 18, 25], alpha: 0.06 };

/** A pen for one canvas. `fade` scales the strength of everything it draws. */
export function createPen(context: CanvasRenderingContext2D, first: PenStyle)
{
    let style = first;
    let fade = 1;
    /** Widest digit per font, so changing figures keep their places. */
    const cells = new Map<string, number>();
    const strength = (alpha: number): void => { context.globalAlpha = alpha * fade; };
    const font = (size: number, strong: boolean): string => `${String(strong ? style.strong : style.plain)} ${String(size)}px "${style.family}", system-ui, sans-serif`;

    const line = (build: Build, role: Role, size: number, { alpha = 1, glow = 1, cap = "round" }: LineInk = {}): void =>
    {
        context.beginPath();
        build(context);
        context.lineCap = cap;
        context.lineJoin = "round";
        strength(alpha * 0.5);
        context.strokeStyle = edge;
        context.lineWidth = size + edgeWidth;
        context.stroke();
        if (style.glow && glow)
        {
            strength(alpha * lineGlow.alpha * glow);
            context.strokeStyle = style.glow;
            for (const width of lineGlow.widths)
            {
                context.lineWidth = size + width;
                context.stroke();
            }
        }
        strength(alpha);
        context.strokeStyle = style.colours[role];
        context.lineWidth = size;
        context.stroke();
    };

    const text = (value: string, x: number, y: number, size: number, role: Role, { align = "center", strong = true, alpha = 1, glow = false, edge: edged = true }: TextInk = {}): void =>
    {
        context.font = font(size, strong);
        context.textAlign = align;
        context.textBaseline = "alphabetic";
        context.lineJoin = "round";
        if (glow && style.glow)
        {
            strength(alpha * textGlow.alpha);
            context.strokeStyle = style.glow;
            for (const width of textGlow.widths)
            {
                context.lineWidth = width;
                context.strokeText(value, x, y);
            }
        }
        if (edged)
        {
            strength(alpha * 0.6);
            context.strokeStyle = edge;
            context.lineWidth = Math.max(3, size * 0.07);
            context.strokeText(value, x, y);
        }
        strength(alpha);
        context.fillStyle = style.colours[role];
        context.fillText(value, x, y);
    };

    return {
        context,
        line,
        text,
        /** How wide a text will be. */
        measure: (value: string, size: number, strong = true): number =>
        {
            context.font = font(size, strong);
            return context.measureText(value).width;
        },
        /** Takes on another look. Also call it when the typeface has loaded, since the digits are measured. */
        restyle: (next: PenStyle): void =>
        {
            style = next;
            cells.clear();
        },
        setFade: (next: number): void => { fade = next; },
        /** The strength for drawing on `context` directly, with the fade applied. */
        strength,
        /** Fills what the callback adds to one path, without an edge. */
        fill: (build: Build, role: Role, alpha = 1): void =>
        {
            context.beginPath();
            build(context);
            strength(alpha);
            context.fillStyle = style.colours[role];
            context.fill();
        },
        /** Glowing figures in cells of equal width, centred on x or ending there. */
        digits: (value: number, x: number, y: number, size: number, role: Role, align: "center" | "right"): void =>
        {
            const face = font(size, true);
            let cell = cells.get(face);
            if (cell === undefined)
            {
                context.font = face;
                cell = Math.max(...Array.from("0123456789", digit => context.measureText(digit).width));
                cells.set(face, cell);
            }
            const figures = String(value);
            const from = align === "right" ? x - cell * (figures.length - 0.5) : x - cell * (figures.length - 1) / 2;
            for (let i = 0; i < figures.length; i++) {text(figures.charAt(i), from + i * cell, y, size, role, { glow: true });}
        },
        /** A soft dark patch behind an instrument, gone at its radius. */
        shade: (x: number, y: number, radius: number, alpha: number): void =>
        {
            const patch = context.createRadialGradient(x, y, 0, x, y, radius);
            patch.addColorStop(0, `rgb(6 12 10 / ${String(alpha)})`);
            patch.addColorStop(0.55, `rgb(6 12 10 / ${String(alpha * 0.6)})`);
            patch.addColorStop(1, "rgb(6 12 10 / 0)");
            strength(1);
            context.fillStyle = patch;
            context.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
        },
    };
}

/** What a HUD part draws with. */
export type Pen = ReturnType<typeof createPen>;
