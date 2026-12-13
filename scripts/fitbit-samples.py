"""Convert extracted Fitbit CSVs to small, de-identified sample vitals records."""
import argparse
import csv
import json
from collections import defaultdict
from datetime import datetime
from pathlib import Path

SOURCE = "https://www.kaggle.com/datasets/arashnic/fitbit"


def rows(source, filename):
    with (source / filename).open(encoding="utf-8-sig", newline="") as stream:
        yield from csv.DictReader(stream)


def timestamp(value):
    for pattern in ("%m/%d/%Y %I:%M:%S %p", "%m/%d/%Y"):
        try:
            return datetime.strptime(value.strip(), pattern)
        except ValueError:
            continue
    raise ValueError(f"Unexpected Fitbit timestamp: {value!r}")


def convert(source, output):
    patients = defaultdict(dict)
    for row in rows(source, "dailyActivity_merged.csv"):
        day = timestamp(row["ActivityDate"]).date().isoformat()
        patients[row["Id"]][day] = {"date": day, "steps": int(row["TotalSteps"])}

    # Use at most seven days per person and retain the first source reading per hour.
    for patient, days in patients.items():
        patients[patient] = {day: days[day] for day in sorted(days)[:7]}

    for row in rows(source, "sleepDay_merged.csv"):
        day = timestamp(row["SleepDay"]).date().isoformat()
        record = patients.get(row["Id"], {}).get(day)
        if record is not None:
            record["sleepMinutes"] = int(row["TotalMinutesAsleep"])

    for row in rows(source, "heartrate_seconds_merged.csv"):
        observed = timestamp(row["Time"])
        record = patients.get(row["Id"], {}).get(observed.date().isoformat())
        if record is not None:
            hour = observed.strftime("%H")
            reading = {"time": observed.strftime("%H:%M:%S"), "bpm": int(row["Value"])}
            readings = record.setdefault("heartRate", {})
            if hour not in readings or reading["time"] < readings[hour]["time"]:
                readings[hour] = reading

    output.mkdir(parents=True, exist_ok=True)
    for index, patient in enumerate(sorted(patients), 1):
        days = list(patients[patient].values())
        for day in days:
            readings = day.get("heartRate", {})
            if readings:
                day["heartRate"] = [readings[hour] for hour in sorted(readings)]
        document = {"sample": True, "source": SOURCE, "days": days}
        (output / f"fitbit-sample-{index:02d}.json").write_text(
            json.dumps(document, indent=2) + "\n", encoding="utf-8"
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Extracted directory containing the three Fitbit CSVs")
    parser.add_argument("output", type=Path, help="Directory for generated sample records")
    args = parser.parse_args()
    convert(args.source, args.output)
