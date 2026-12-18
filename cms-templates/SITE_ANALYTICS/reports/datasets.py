"""Build the three detail datasets for the Real marketing dashboard."""
from pathlib import Path
import sys
import build

# Headers are deliberately explicit. The first row of each SQL file also documents
# the order of the columns consumed by the application.
def package(key, output):
    path = Path(__file__).with_name(key + ".sql")
    source = path.read_text()
    columns = source.splitlines()[0].removeprefix("-- columns: ").split()
    if not columns or len(columns) != len(set(columns)) or not all(c.isidentifier() for c in columns):
        raise ValueError("Invalid column list")
    # Keep a count row even on empty periods. Reject truncated files in the client.
    names = ", ".join(columns)
    projections = ",\n".join(
        f"CASE WHEN {c}::text ~ '^[[:space:]]*[=+@-]' THEN '~' || {c}::text "
        f"WHEN {c}::text LIKE '~%' THEN '~' || {c}::text ELSE coalesce({c}::text,'') END AS {c}"
        for c in columns
    )
    query = Path(__file__).with_name("period.sql").read_text() + source
    query += f"""
, data ({names}) AS (SELECT * FROM facts)
SELECT 'COUNT' AS row_kind, count(*)::text AS row_count, {', '.join("'' AS " + c for c in columns)}
FROM data
UNION ALL
SELECT 'ROW', '', {projections} FROM data
ORDER BY row_kind, 3, 4
"""
    name = "Marketing" + key.title()
    parameters = build.PARAMETERS[:3]
    if key == "traffic":
        parameters += (("VISIT_KEYS", "String", '""'),)
    build.build(output / ("MARKETING_" + key.upper() + ".zip"), name=name, version="1.1.0" if key == "traffic" else "1.0.1",
                xml=build.template(query, ("row_kind", "row_count", *columns), name, parameters, ()))


if __name__ == "__main__":
    target = Path(sys.argv[1])
    target.mkdir(parents=True, exist_ok=True)
    for dataset in ("traffic", "funnel", "subscriptions"):
        package(dataset, target)
