"""Run coactive_data_service's local sargassum-analyze on VIIRS NFAI instead of OLCI NFAI/MCI.

The production detector reads CMEMS ``cmems_obs-mob_glo_bgc_nrt_mr_olci_P1D-i``,
whose archive only holds the last few months. The VIIRS dataset in the same
product reaches back to November 2024, but has NFAI only, no MCI. For backfilling
the track record we swap the dataset and let NFAI alone decide detection
(MCI is filled as always passing wherever NFAI is valid). Everything else -
currents, drift, forecast and scoring - is the unchanged CDS code.

Same arguments as coactive_data_service/scripts/local-sargassum-analyze.py.
"""
from __future__ import annotations

import os
from pathlib import Path
import runpy
import sys

CDS_REPO = Path(os.environ.get("CDS_REPO", Path(__file__).resolve().parent.parent.parent / "coactive_data_service"))
sys.path.insert(0, str(CDS_REPO / "containers" / "sargassum"))

from app.sources import cmems  # noqa: E402

VIIRS_DATASET = "cmems_obs-mob_glo_bgc_nrt_mr_viirs_P1D-i"
original_fetch_nfai = cmems.fetch_nfai


def with_mci(open_dataset):
    def opened(**kwargs):
        dataset = open_dataset(**kwargs)
        # Always passes the MCI >= MCI_MIN test where NFAI is valid, NaN elsewhere.
        return dataset.assign(mci=dataset["nfai"] * 0 + 1.0)
    return opened


def fetch_viirs_nfai(credentials, window, aoi, workspace, open_dataset=cmems._default_open_dataset):
    return original_fetch_nfai(credentials, window, aoi, workspace, open_dataset=with_mci(open_dataset))


cmems.NFAI_DATASET = VIIRS_DATASET
cmems.NFAI_VARIABLES = ("nfai", "flag_nfai")
cmems.fetch_nfai = fetch_viirs_nfai

sys.argv[0] = str(CDS_REPO / "scripts" / "local-sargassum-analyze.py")
runpy.run_path(sys.argv[0], run_name="__main__")
