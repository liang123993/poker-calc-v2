// src/lib/pokernow/readScreenshot.ts
// Browser only: cleans up a PokerNow screenshot and reads its text with Tesseract.js.
// The image itself never leaves the device.

export interface PixelImage {
    data: Uint8ClampedArray;
    width: number;
    height: number;
}

export interface Panel {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface ScreenshotReader {
    read(file: File): Promise<string>;
    close(): Promise<void>;
}

const MAX_PIXELS = 16_000_000; // iOS refuses larger canvases
const MIN_WIDTH = 1100;
const TARGET_WIDTH = 1200;
const LIGHT = 215; // white, plus the pale grey tab bar and card borders

const isLight = ({ data }: PixelImage, pixel: number) =>
    data[pixel * 4] >= LIGHT && data[pixel * 4 + 1] >= LIGHT && data[pixel * 4 + 2] >= LIGHT;

// Longest stretch of counts at or above the minimum, bridging small gaps
function longestStretch(counts: Uint32Array, minimum: number, maxGap: number) {
    let best = { start: 0, length: 0 };
    let start = -1;
    let last = -1;
    for (let i = 0; i < counts.length; i++) {
        if (counts[i] < minimum) continue;
        if (start === -1 || i - last > maxGap + 1) start = i;
        last = i;
        if (last - start + 1 > best.length) best = { start, length: last - start + 1 };
    }
    return best;
}

// Find the white ledger panel, or return the whole image if there is no clear one
export function findLedgerPanel(image: PixelImage): Panel {
    const { width, height } = image;
    const whole = { x: 0, y: 0, width, height };

    const rowCounts = new Uint32Array(height);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (isLight(image, y * width + x)) rowCounts[y]++;
        }
    }
    const rows = longestStretch(rowCounts, width * 0.45, Math.ceil(height * 0.01));
    if (rows.length < height * 0.1) return whole;

    const columnCounts = new Uint32Array(width);
    for (let y = rows.start; y < rows.start + rows.length; y++) {
        for (let x = 0; x < width; x++) {
            if (isLight(image, y * width + x)) columnCounts[x]++;
        }
    }
    const columns = longestStretch(columnCounts, rows.length * 0.5, Math.ceil(width * 0.02));
    if (columns.length < width * 0.4) return whole;

    return { x: columns.start, y: rows.start, width: columns.length, height: rows.length };
}

// Whiten the dark backdrop showing around the panel's rounded corners, which OCR reads as marks
function whitenCorners(image: PixelImage) {
    const { data, width, height } = image;
    const radius = Math.min(Math.round(width * 0.06), Math.floor(height / 2));
    const whiten = (y: number, from: number, step: number) => {
        for (let i = 0; i < radius; i++) {
            const pixel = y * width + from + i * step;
            if (isLight(image, pixel)) return;
            data.fill(255, pixel * 4, pixel * 4 + 4);
        }
    };
    for (let i = 0; i < radius; i++) {
        for (const y of [i, height - 1 - i]) {
            whiten(y, 0, 1);
            whiten(y, width - 1, -1);
        }
    }
}

// Greyscale with strong contrast, so pale grey IDs and green amounts become readable
export function cleanPixels(image: PixelImage) {
    whitenCorners(image);
    const { data } = image;
    for (let i = 0; i < data.length; i += 4) {
        const grey = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        data[i] = data[i + 1] = data[i + 2] = grey * 2.5 - 382; // clamped by the array
    }
}

function createCanvas(width: number, height: number) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("This browser cannot process images");
    context.fillStyle = "#fff"; // flatten transparency on white
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = "high";
    return { canvas, context };
}

async function prepareImage(file: File): Promise<HTMLCanvasElement> {
    const url = URL.createObjectURL(file);
    try {
        const image = new Image();
        image.src = url;
        await image.decode();

        const fit = Math.min(1, Math.sqrt(MAX_PIXELS / (image.naturalWidth * image.naturalHeight)));
        const width = Math.max(1, Math.floor(image.naturalWidth * fit));
        const height = Math.max(1, Math.floor(image.naturalHeight * fit));
        const original = createCanvas(width, height);
        original.context.drawImage(image, 0, 0, width, height);

        const panel = findLedgerPanel(original.context.getImageData(0, 0, width, height));
        const enlarge = panel.width < MIN_WIDTH ? TARGET_WIDTH / panel.width : 1;
        const scale = Math.min(enlarge, Math.sqrt(MAX_PIXELS / (panel.width * panel.height)));
        const cleaned = createCanvas(
            Math.max(1, Math.floor(panel.width * scale)),
            Math.max(1, Math.floor(panel.height * scale))
        );
        cleaned.context.drawImage(
            original.canvas,
            panel.x, panel.y, panel.width, panel.height,
            0, 0, cleaned.canvas.width, cleaned.canvas.height
        );

        const pixels = cleaned.context.getImageData(0, 0, cleaned.canvas.width, cleaned.canvas.height);
        cleanPixels(pixels);
        cleaned.context.putImageData(pixels, 0, 0);
        return cleaned.canvas;
    } finally {
        URL.revokeObjectURL(url);
    }
}

export async function createScreenshotReader(): Promise<ScreenshotReader> {
    const { createWorker, OEM, PSM } = await import("tesseract.js");

    // createWorker never settles if its language file fails to download, so its
    // error handler has to reject instead.
    const worker = await new Promise<Awaited<ReturnType<typeof createWorker>>>((resolve, reject) => {
        createWorker("eng", OEM.LSTM_ONLY, { errorHandler: reject }).then(resolve, reject);
    });

    try {
        await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
    } catch (error) {
        await worker.terminate();
        throw error;
    }

    return {
        async read(file) {
            const { data } = await worker.recognize(await prepareImage(file));
            return data.text;
        },
        async close() {
            await worker.terminate();
        },
    };
}
