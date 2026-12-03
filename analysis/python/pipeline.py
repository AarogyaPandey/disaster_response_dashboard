"""FloodScope source preparation command line.

Examples:
  python -m analysis.python.pipeline project-assets
  python -m analysis.python.pipeline project-assets --generate-reaches
  python -m analysis.python.pipeline status
  python -m analysis.python.pipeline unosat --download
  python -m analysis.python.pipeline unosat --impact-zip a.zip --coverage-zip b.zip
  python -m analysis.python.pipeline reaches --centerline river.geojson --upstream-lon 85.14 --upstream-lat 28.26

Do not invent sources or overwrite processed outputs without --force.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

from .contracts import RAW, InputError
from .preflight import audit_sources
from .reaches import prepare_reaches
from .project_assets import DATA, validate_repository_assets, prepare_repository_reaches
from .unosat import URLS, download_zip, prepare_unosat


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="FloodScope coverage-aware input preparation")
    commands = parser.add_subparsers(dest="command",required=True)
    status = commands.add_parser("status",help="Audit source readiness without creating statistics")
    status.add_argument("--source-dir",type=Path,default=RAW)

    acquire = commands.add_parser("unosat",help="Create distinct UNOSAT impact and analysis-coverage GeoJSONs")
    acquire.add_argument("--download",action="store_true",
                         help="Download the official UNOSAT archive files, not the map AOI frame")
    acquire.add_argument("--impact-zip",type=Path)
    acquire.add_argument("--coverage-zip",type=Path)
    acquire.add_argument("--source-dir",type=Path,default=RAW)
    acquire.add_argument("--force",action="store_true",help="Explicitly permit overwriting source/output files")

    reaches = commands.add_parser("reaches",help="Build QA-reviewable 5-km reach polygons")
    reaches.add_argument("--centerline",type=Path,required=True,
                         help="Pre-reviewed connected river centerline; NOT a chainage CSV")
    reaches.add_argument("--upstream-lon",type=float,required=True)
    reaches.add_argument("--upstream-lat",type=float,required=True)
    reaches.add_argument("--reach-length-m",type=float,default=5000)
    reaches.add_argument("--corridor-m",type=float,default=1500)
    reaches.add_argument("--sample-step-m",type=float,default=500)
    reaches.add_argument("--source-dir",type=Path,default=RAW)
    reaches.add_argument("--force",action="store_true")

    assets = commands.add_parser("project-assets",
        help="Inspect the committed river and building-status shapefiles")
    assets.add_argument("--source-dir",type=Path,default=DATA)
    assets.add_argument("--output-dir",type=Path,default=RAW)
    assets.add_argument("--generate-reaches",action="store_true",
        help="Generate draft 5-km reach polygons (manual QA still required)")
    assets.add_argument("--force",action="store_true",
        help="Explicitly overwrite earlier draft reaches after checking source changes")

    args = parser.parse_args(argv)
    try:
        if args.command == "status":
            result = audit_sources(args.source_dir)
            print(json.dumps(result,indent=2))
            return 0 if result["ready_for_exposure_statistics"] else 2
        if args.command == "project-assets":
            result = validate_repository_assets(args.source_dir)
            if args.generate_reaches:
                result["draft_reach_generation"] = prepare_repository_reaches(
                    folder=args.source_dir,output_dir=args.output_dir,overwrite=args.force
                )
            print(json.dumps(result,indent=2))
            return 0
        if args.command == "unosat":
            if args.download:
                if args.impact_zip or args.coverage_zip:
                    parser.error("--download cannot be combined with manual --impact-zip / --coverage-zip")
                folder = args.source_dir / "sources" / "unosat_2026"
                folder.mkdir(parents=True,exist_ok=True)
                impact_zip = folder / "impact.zip"
                coverage_zip = folder / "analysis_coverage.zip"
                download_zip(URLS["impact"],impact_zip,overwrite=args.force)
                download_zip(URLS["coverage"],coverage_zip,overwrite=args.force)
            else:
                if not args.impact_zip or not args.coverage_zip:
                    parser.error("Provide both official ZIPs, or use --download")
                impact_zip=args.impact_zip
                coverage_zip=args.coverage_zip
            result = prepare_unosat(
                impact_zip,coverage_zip,overwrite=args.force,output_dir=args.source_dir
            )
        else:
            result = prepare_reaches(
                args.centerline,args.upstream_lon,args.upstream_lat,
                output=args.source_dir/"reaches.geojson",
                overwrite=args.force,reach_length_m=args.reach_length_m,
                corridor_m=args.corridor_m,sample_step_m=args.sample_step_m
            )
        print(json.dumps(result,indent=2))
        return 0
    except (InputError,OSError,ValueError) as exc:
        print(f"FloodScope input validation: {exc}",file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
