#!/usr/bin/env python3
"""A sharper castle backdrop: Dave's panorama with its mountain band replaced by Gemini upscales (Dave, 9 Dec).

    python3 py/make_panorama_hires.py scenes/castle/source scenes/castle/backdrop.jpg

Inputs in the source folder:
  panorama.jpeg                    the 360-degree equirectangular panorama (1408 x 704)
  pano-slices/slice-DDD.png        the 110-degree slices this script cuts (--slices), rows 160-544 of
                                   the panorama, centred on DDD = 000, 090, 180, 270 degrees of its x
  mountain-upscaled-DDD.jpeg       Gemini's upscale of each slice ("keep everything where it is")

Steps:
  - the panorama's seam is cross-faded over 32 columns (as py/make_panorama_backdrop.py), and it is
    enlarged to the output size (OUT_W x OUT_W/2, Lanczos) for the sky and the near foreground;
  - each upscale is aligned to the enlarged panorama: an affine fit of SIFT matches (Gemini kept the
    layout to about half a pixel) and then a smoothed dense optical flow, which takes out the few
    places it drifted (redrawn clouds, up to ~25 px) so that neighbouring upscales agree where they
    overlap;
  - its colour is matched at low frequency to the panorama (Gemini's came back slightly darker),
    keeping only its fine detail of its own;
  - the four are feathered together across their 20-degree overlaps, and into the panorama over the
    top and bottom of the band;
  - the result is mirrored left to right, as make_panorama_backdrop.py does for the renderer.
Prints the size and the horizon row for scene.json.
"""
import json, os, sys
import cv2
import numpy as np

SLICE_DEG, ROW0, ROW1, OUT_W = 110, 160, 544, 3456
DEGS = (0, 90, 180, 270)


def cut_slices(src):
    pano = cv2.imread(os.path.join(src, 'panorama.jpeg'))
    H, W = pano.shape[:2]
    P = np.hstack([pano, pano])
    w = round(SLICE_DEG / 360 * W)
    os.makedirs(os.path.join(src, 'pano-slices'), exist_ok=True)
    for d in DEGS:
        x0 = (round(d / 360 * W) - w // 2) % W
        cv2.imwrite(os.path.join(src, f'pano-slices/slice-{d:03d}.png'), P[ROW0:ROW1, x0:x0 + w])


def main(src, dst):
    pano = cv2.imread(os.path.join(src, 'panorama.jpeg')).astype(np.float32)
    H, W = pano.shape[:2]
    B = 32
    for i in range(B):                                   # the seam, as make_panorama_backdrop.py
        f = 0.5 * (1 - (i + 0.5) / B)
        l, r = pano[:, i].copy(), pano[:, W - 1 - i].copy()
        pano[:, i] = l * (1 - f) + r * f
        pano[:, W - 1 - i] = r * (1 - f) + l * f
    k = OUT_W / W
    OW, OH = OUT_W, round(H * k)
    base = cv2.resize(pano, (OW, OH), interpolation=cv2.INTER_LANCZOS4)
    BB = np.hstack([base, base])                         # wraps: slice 000 straddles the seam

    sw = round(SLICE_DEG / 360 * W)                      # slice width in panorama pixels (as cut)
    y0, y1 = round(ROW0 * k), round(ROW1 * k)
    acc = np.zeros((OH, 2 * OW, 3), np.float32)
    wsum = np.zeros((OH, 2 * OW), np.float32)
    sift, bf = cv2.SIFT_create(20000), cv2.BFMatcher()
    dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    report = []
    for d in DEGS:
        up = cv2.imread(os.path.join(src, f'mountain-upscaled-{d:03d}.jpeg')).astype(np.float32)
        x0 = (round(d / 360 * W) - sw // 2) % W
        X0, X1 = round(x0 * k), round((x0 + sw) * k)
        tw, th = X1 - X0, y1 - y0
        tgt = BB[y0:y1, X0:X1]
        up = cv2.resize(up, (tw, th), interpolation=cv2.INTER_AREA if up.shape[1] > tw else cv2.INTER_CUBIC)
        g_up = cv2.cvtColor(up.astype(np.uint8), cv2.COLOR_BGR2GRAY)
        g_t = cv2.cvtColor(np.clip(tgt, 0, 255).astype(np.uint8), cv2.COLOR_BGR2GRAY)
        k1, d1 = sift.detectAndCompute(g_up, None)
        k2, d2 = sift.detectAndCompute(g_t, None)
        m = [a for a, b in bf.knnMatch(d1, d2, k=2) if a.distance < 0.75 * b.distance]
        p1 = np.float32([k1[x.queryIdx].pt for x in m]); p2 = np.float32([k2[x.trainIdx].pt for x in m])
        A, inl = cv2.estimateAffine2D(p1, p2, ransacReprojThreshold=6)
        up = cv2.warpAffine(up, A, (tw, th), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        g_up = cv2.warpAffine(g_up, A, (tw, th), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        # dense flow, target -> upscale, on blurred images (the upscale has detail the target lacks)
        fl = dis.calc(cv2.GaussianBlur(g_t, (0, 0), 3), cv2.GaussianBlur(g_up, (0, 0), 3), None)
        fl = cv2.GaussianBlur(fl, (0, 0), 12)
        gx, gy = np.meshgrid(np.arange(tw, dtype=np.float32), np.arange(th, dtype=np.float32))
        up = cv2.remap(up, gx + fl[..., 0], gy + fl[..., 1], cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        # colour at low frequency from the panorama, detail from the upscale
        s = 10 * k
        up = up + cv2.GaussianBlur(tgt, (0, 0), s) - cv2.GaussianBlur(up, (0, 0), s)
        # weights: ramps over the outer 20 degrees each side (two neighbours sum to 1), and over 6% top and bottom
        ov = (SLICE_DEG - 90) / SLICE_DEG * tw
        wx = np.clip(np.minimum(gx[0] + 0.5, tw - gx[0] - 0.5) / ov, 0, 1)
        wx = wx * wx * (3 - 2 * wx)
        fy = 0.06 * th
        wy = np.clip(np.minimum(gy[:, 0] + 0.5, th - gy[:, 0] - 0.5) / fy, 0, 1)
        wy = wy * wy * (3 - 2 * wy)
        w = wy[:, None] * wx[None, :]
        acc[y0:y1, X0:X1] += up * w[..., None]
        wsum[y0:y1, X0:X1] += w
        mag = np.linalg.norm(fl, axis=2)
        report.append({'deg': d, 'matches': int(inl.sum()), 'flowMedian': round(float(np.median(mag)), 2),
                       'flowMax': round(float(mag.max()), 1)})
    acc = acc[:, :OW] + acc[:, OW:]                     # fold the wrapped half back
    wsum = wsum[:, :OW] + wsum[:, OW:]
    # neighbouring ramps sum to 1; where the band's weight falls short, the panorama fills in
    out = (acc + base * np.clip(1 - wsum, 0, 1)[..., None]) / np.maximum(wsum, 1)[..., None]
    out = out[:, ::-1]
    cv2.imwrite(dst, np.clip(out, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 90])
    print(json.dumps({'size': [OW, OH], 'horizonRow': OH // 2, 'slices': report}))


if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == '--slices':
        cut_slices(sys.argv[2])
    else:
        main(sys.argv[1], sys.argv[2])
