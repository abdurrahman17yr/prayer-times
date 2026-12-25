"""Independent astronomical prayer time calculation.

Used to (1) cross-check the values returned by the Aladhan API and (2) keep the site
working if that API is unreachable. Formulae follow PrayTimes.org (USNO solar position).

Parameters for Bangladesh: Fajr 18°, Isha 18° (University of Islamic Sciences, Karachi)
and Hanafi Asr (shadow = 2 x object length + noon shadow).
"""
import math
from datetime import date

FAJR_ANGLE = 18.0
ISHA_ANGLE = 18.0
ASR_SHADOW_FACTOR = 2.0
SUNSET_ANGLE = 0.833  # refraction + solar radius
UTC_OFFSET_HOURS = 6.0  # Bangladesh Standard Time


def _sun(julian_day: float) -> tuple[float, float]:
    """Return (declination in radians, equation of time in hours)."""
    d = julian_day - 2451545.0
    g = math.radians((357.529 + 0.98560028 * d) % 360)
    q = (280.459 + 0.98564736 * d) % 360
    ecliptic = math.radians((q + 1.915 * math.sin(g) + 0.020 * math.sin(2 * g)) % 360)
    obliquity = math.radians(23.439 - 0.00000036 * d)
    right_ascension = math.degrees(
        math.atan2(math.cos(obliquity) * math.sin(ecliptic), math.cos(ecliptic))
    ) / 15 % 24
    declination = math.asin(math.sin(obliquity) * math.sin(ecliptic))
    equation = q / 15 - right_ascension
    if equation > 12:
        equation -= 24
    if equation < -12:
        equation += 24
    return declination, equation


def calculate_exact(day: date, latitude: float, longitude: float) -> dict[str, float]:
    """Prayer times as fractional minutes after midnight, Bangladesh time."""
    julian = day.toordinal() + 1721424.5 - longitude / 360
    phi = math.radians(latitude)

    def noon(portion):
        return (12 - _sun(julian + portion)[1]) % 24

    def at_angle(angle_deg, portion, before_noon):
        declination, _ = _sun(julian + portion)
        cos_h = (-math.sin(math.radians(angle_deg)) - math.sin(declination) * math.sin(phi)) / (
            math.cos(declination) * math.cos(phi)
        )
        hour_angle = math.degrees(math.acos(cos_h)) / 15
        return noon(portion) + (-hour_angle if before_noon else hour_angle)

    def asr(portion):
        declination, _ = _sun(julian + portion)
        altitude = math.atan(1 / (ASR_SHADOW_FACTOR + math.tan(abs(phi - declination))))
        return at_angle(-math.degrees(altitude), portion, False)

    hours = {"fajr": 5.0, "sunrise": 6.0, "dhuhr": 12.0, "asr": 16.0, "maghrib": 18.0, "isha": 19.0}
    for _ in range(3):  # each pass refines the sun's position at the estimated time
        portion = {name: value / 24 for name, value in hours.items()}
        hours = {
            "fajr": at_angle(FAJR_ANGLE, portion["fajr"], True),
            "sunrise": at_angle(SUNSET_ANGLE, portion["sunrise"], True),
            "dhuhr": noon(portion["dhuhr"]),
            "asr": asr(portion["asr"]),
            "maghrib": at_angle(SUNSET_ANGLE, portion["maghrib"], False),
            "isha": at_angle(ISHA_ANGLE, portion["isha"], False),
        }
    shift = UTC_OFFSET_HOURS - longitude / 15
    return {name: (value + shift) * 60 for name, value in hours.items()}


def calculate(day: date, latitude: float, longitude: float) -> dict[str, int]:
    """Prayer times rounded to the nearest minute after midnight."""
    return {name: int(value + 0.5) for name, value in calculate_exact(day, latitude, longitude).items()}
