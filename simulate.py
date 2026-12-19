"""Closed-loop simulation: vehicle approaches the SAMPLE sharp curve C3.

Driver models: 'attentive' (brakes after a reaction time once warned) and
'distracted' (never responds). Shows whether auto-slow brings the vehicle to a
safe entry speed and how hard it has to work.
"""
import os
from app.curves import CurveIndex
from app.engine import SessionState, Telemetry, evaluate, safe_speed_ms, PROFILES, KMH

IDX = CurveIndex.from_file(os.path.join(os.path.dirname(__file__), "data", "curves_sample.json"))
C3 = next(c for c in IDX.curves if c.id == "C3")
M_PER_DEG = 111320.0


def run(vehicle, v0_kmh, driver, condition="dry", acc=5.0, dt=0.2):
    prof = PROFILES[vehicle]
    vs = safe_speed_ms(C3.radius_m, prof, condition) * KMH
    st, v = SessionState(), v0_kmh / KMH
    lat, t, warned_at, start_t, max_dec = C3.lat - 700 / M_PER_DEG, 0.0, None, None, 0.0
    brake = False
    while lat < C3.lat and t < 120:
        d = evaluate(st, Telemetry("sim", vehicle, t, lat, C3.lon, 0.0, v * KMH,
                                   gps_accuracy_m=acc, brake_pressed=brake, condition=condition), IDX)
        if d.level >= 2 and warned_at is None:
            warned_at = t
        driver_dec = 0.0
        brake = False
        if driver == "attentive" and warned_at is not None and t - warned_at >= prof.grace_s * 0.7:
            if v * KMH > vs * 0.97:
                driver_dec, brake = prof.comfort_decel, True
        v_new = v - driver_dec * dt
        if d.action == "limit_speed":
            if start_t is None:
                start_t = t
            v_new = min(v_new, v - d.decel_cmd * dt) if v * KMH > vs * 1.05 else v_new
        v_new = max(v_new, 0)
        max_dec = max(max_dec, (v - v_new) / dt)
        v, lat, t = v_new, lat + v_new * dt / M_PER_DEG, t + dt
    return dict(vehicle=vehicle, start=v0_kmh, driver=driver, cond=condition,
                v_safe=round(vs), entry=round(v * KMH), auto_slow=start_t is not None,
                max_decel=round(max_dec, 2),
                ok="SAFE" if v * KMH <= vs * 1.10 else "TOO FAST")


if __name__ == "__main__":
    rows = []
    for veh, v0 in (("bike", 70), ("car", 90), ("truck", 70)):
        for drv in ("attentive", "distracted"):
            rows.append(run(veh, v0, drv))
    rows.append(run("bike", 70, "distracted", condition="wet"))
    rows.append(run("car", 90, "distracted", acc=40.0))   # bad GPS: must NOT auto-slow
    print(f"{'vehicle':7} {'start':>5} {'driver':10} {'cond':5} {'v_safe':>6} {'entry':>5} {'auto':>5} {'maxdec':>6}  result")
    for r in rows:
        print(f"{r['vehicle']:7} {r['start']:5} {r['driver']:10} {r['cond']:5} {r['v_safe']:6} "
              f"{r['entry']:5} {str(r['auto_slow']):>5} {r['max_decel']:6}  {r['ok']}")
