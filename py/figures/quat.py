"""Quaternion helpers, (x, y, z, w) order as in three.js, vectorised over leading axes."""
import numpy as np


def normalize(q):
    return q / np.linalg.norm(q, axis=-1, keepdims=True)


def conj(q):
    return q * np.array([-1.0, -1.0, -1.0, 1.0])


def mul(a, b):
    """Hamilton product a ⊗ b (apply b first, then a)."""
    ax, ay, az, aw = np.moveaxis(a, -1, 0)
    bx, by, bz, bw = np.moveaxis(b, -1, 0)
    return np.stack([
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    ], axis=-1)


def apply(q, v):
    """Rotate vectors v (..., 3) by unit quaternions q (..., 4)."""
    u = q[..., :3]
    w = q[..., 3:4]
    t = 2.0 * np.cross(u, v)
    return v + w * t + np.cross(u, t)


def from_axis_angle(axis, angle):
    axis = np.asarray(axis, dtype=float)
    axis = axis / np.linalg.norm(axis, axis=-1, keepdims=True)
    half = 0.5 * np.asarray(angle, dtype=float)[..., None]
    return np.concatenate([axis * np.sin(half), np.cos(half)], axis=-1)


def between(u, v):
    """Smallest rotation taking direction u to direction v."""
    u = u / np.linalg.norm(u, axis=-1, keepdims=True)
    v = v / np.linalg.norm(v, axis=-1, keepdims=True)
    d = np.sum(u * v, axis=-1, keepdims=True)
    c = np.cross(u, v)
    q = np.concatenate([c, 1.0 + d], axis=-1)
    # Opposite directions: rotate 180° about any axis perpendicular to u.
    opp = (1.0 + d[..., 0]) < 1e-8
    if np.any(opp):
        alt = np.cross(u, np.array([1.0, 0.0, 0.0]))
        small = np.linalg.norm(alt, axis=-1) < 1e-6
        alt = np.where(small[..., None], np.cross(u, np.array([0.0, 1.0, 0.0])), alt)
        q = np.where(opp[..., None], np.concatenate([alt, np.zeros_like(d)], axis=-1), q)
    return normalize(q)


def to_matrix(q):
    x, y, z, w = np.moveaxis(normalize(q), -1, 0)
    return np.stack([
        np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)], -1),
        np.stack([2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)], -1),
        np.stack([2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)], -1),
    ], axis=-2)


def from_matrix(m):
    """Rotation matrices (..., 3, 3) → unit quaternions (w ≥ 0 not enforced)."""
    m = np.asarray(m, dtype=float)
    shp = m.shape[:-2]
    m = m.reshape(-1, 3, 3)
    out = np.empty((m.shape[0], 4))
    tr = m[:, 0, 0] + m[:, 1, 1] + m[:, 2, 2]
    for i in range(m.shape[0]):
        r = m[i]
        if tr[i] > 0:
            s = 0.5 / np.sqrt(tr[i] + 1.0)
            out[i] = [(r[2, 1] - r[1, 2]) * s, (r[0, 2] - r[2, 0]) * s, (r[1, 0] - r[0, 1]) * s, 0.25 / s]
        elif r[0, 0] > r[1, 1] and r[0, 0] > r[2, 2]:
            s = 2.0 * np.sqrt(1.0 + r[0, 0] - r[1, 1] - r[2, 2])
            out[i] = [0.25 * s, (r[0, 1] + r[1, 0]) / s, (r[0, 2] + r[2, 0]) / s, (r[2, 1] - r[1, 2]) / s]
        elif r[1, 1] > r[2, 2]:
            s = 2.0 * np.sqrt(1.0 + r[1, 1] - r[0, 0] - r[2, 2])
            out[i] = [(r[0, 1] + r[1, 0]) / s, 0.25 * s, (r[1, 2] + r[2, 1]) / s, (r[0, 2] - r[2, 0]) / s]
        else:
            s = 2.0 * np.sqrt(1.0 + r[2, 2] - r[0, 0] - r[1, 1])
            out[i] = [(r[0, 2] + r[2, 0]) / s, (r[1, 2] + r[2, 1]) / s, 0.25 * s, (r[1, 0] - r[0, 1]) / s]
    return normalize(out).reshape(shp + (4,))


def rotation_part(m4):
    """Rotation of a similarity transform (..., 4, 4) (uniform scale), via SVD for robustness."""
    a = np.asarray(m4)[..., :3, :3]
    u, _, vt = np.linalg.svd(a)
    r = u @ vt
    if np.any(np.linalg.det(r) < 0):
        raise ValueError('transform contains a reflection')
    return from_matrix(r)


AXES = {'X': np.array([1.0, 0, 0]), 'Y': np.array([0, 1.0, 0]), 'Z': np.array([0, 0, 1.0])}


def from_euler(deg, order):
    """BVH Euler angles (..., 3) in degrees, listed in channel order (e.g. 'ZXY'): R = R0 · R1 · R2."""
    rad = np.radians(deg)
    q = None
    for k, ax in enumerate(order):
        qk = from_axis_angle(AXES[ax], rad[..., k])
        q = qk if q is None else mul(q, qk)
    return q


def to_euler_zxy(q):
    """Inverse of from_euler(·, 'ZXY'): R = Rz(z) Rx(x) Ry(y); returns degrees (z, x, y)."""
    r = to_matrix(q)
    x = np.arcsin(np.clip(r[..., 2, 1], -1.0, 1.0))
    y = np.arctan2(-r[..., 2, 0], r[..., 2, 2])
    z = np.arctan2(-r[..., 0, 1], r[..., 1, 1])
    return np.degrees(np.stack([z, x, y], axis=-1))


def hemisphere_continuous(q, axis=0):
    """Flip signs along `axis` so consecutive quaternions have a non-negative dot product."""
    q = np.array(q, dtype=float)
    q = np.moveaxis(q, axis, 0)
    for t in range(1, q.shape[0]):
        flip = np.sum(q[t] * q[t - 1], axis=-1) < 0
        q[t][flip] *= -1
    return np.moveaxis(q, 0, axis)
