.PHONY: reproduce

reproduce:
	python -m analysis.python.pipeline status
	Rscript analysis/R/01_exposure_analysis.R
