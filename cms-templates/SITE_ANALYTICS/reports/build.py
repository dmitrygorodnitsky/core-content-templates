"""Package the dev-1 Marketing Overview for Core RPT (JasperReports 7)."""
from pathlib import Path
import sys
import zipfile

VERSION = "0.4.1"
NAME = "MarketingOverview"
COLUMNS = (
    "row_kind", "visits", "page_views", "leads", "converted", "conversion_pct",
    "visitors", "qualified", "held", "form_id", "form_type", "campaign_id",
    "first_link", "last_link",
)
DASHBOARD = ("visit_day", "landing", "channel", "starts", "submits", "source", "form_time", "goal",
             "unverified", "missing_visits")
PARAMETERS = (
    ("ORGANIZATION_ID", "Integer", "0"),
    ("FROM_DATE", "String", '""'),
    ("TO_DATE", "String", '""'),
    ("CAMPAIGN_ID", "String", '"*"'),
    ("DETAILS", "String", '"N"'),
)


def template(query=None, columns=COLUMNS + DASHBOARD, name=NAME, parameters=PARAMETERS, extra=DASHBOARD):
    if query is None:
        query = Path(__file__).with_name("overview.sql").read_text(encoding="utf-8").strip()
    if "$P!" in query or "]]>" in query:
        raise ValueError("Use bound Jasper parameters inside the SQL dataset")
    width = 220
    total_width = width * len(columns)
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        f'<jasperReport name="{name}" language="java" pageWidth="{total_width}" '
        f'pageHeight="850" columnWidth="{total_width}" leftMargin="0" rightMargin="0" '
        'topMargin="0" bottomMargin="0" ignorePagination="true">',
        '<property name="net.sf.jasperreports.print.keep.full.text" value="true"/>',
    ]
    for key, kind, value in parameters:
        lines.append(f'<parameter name="{key}" class="java.lang.{kind}">'
                     f'<defaultValueExpression><![CDATA[{value}]]></defaultValueExpression></parameter>')
    lines.extend(['<query language="SQL"><![CDATA[', query, ']]></query>'])
    lines.extend(f'<field name="{key}" class="java.lang.String"/>' for key in columns)
    # Jasper exports a grid. Identical edges avoid phantom columns in CSV.
    for header in (True, False):
        lines.append('<columnHeader height="20">' if header else '<detail><band height="20">')
        for index, key in enumerate(columns):
            if header:
                kind, body = "staticText", f"<text>{key}</text>"
            else:
                kind, body = "textField", f"<expression><![CDATA[$F{{{key}}}]]></expression>"
            if key in extra:
                body = ('<printWhenExpression><![CDATA["OVERVIEW".equals($P{DETAILS})]]>'
                        '</printWhenExpression>') + body
            lines.append(f'<element kind="{kind}" x="{index * width}" y="0" '
                         f'width="{width}" height="20">{body}</element>')
        lines.append('</columnHeader>' if header else '</band></detail>')
    return "\n".join(lines + ["</jasperReport>", ""])


def build(path, *, xml=None, name=NAME, version=VERSION):
    xml = xml or template()
    manifest = (f"Manifest-Version: 1.0\r\nImplementation-Title: {name.replace('Marketing', 'Marketing ')}\r\n"
                f"Implementation-Version: {version}\r\n\r\n")
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("META-INF/MANIFEST.MF", manifest)
        archive.writestr(name + ".jrxml", xml)


if __name__ == "__main__":
    if len(sys.argv) != 2 or not sys.argv[1].endswith(".zip"):
        raise SystemExit("Usage: python3 build.py OUTPUT.zip")
    build(sys.argv[1])
