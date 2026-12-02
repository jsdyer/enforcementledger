# Enforcement Ledger

[Search federal environmental convictions](https://coolcode.ca/enforcementledger/). Find a corporation as reported, choose an offence province or territory, filter by published Act category or legislative text and bound the conviction date. Follow the federal reference to read the regulator’s record. The [2024 Fisheries Act example](https://coolcode.ca/enforcementledger/results/fisheries-act-2024/) shows a reproducible lookup.

<!-- coolcode:guide -->
Choose a dated edition, then search part of a reported corporate name or filter by offence province, legislation and conviction date. Each edition limits the federal export to convictions dated in the five years ending on its check date. The workbook itself also contains older records. The edition archive preserves normalized rows and fingerprints. Subsequent captures distinguish an older date passing the cutoff, a reference absent from the newer capture, and altered published fields at the same federal reference.
<!-- /coolcode:guide -->

## Federal sources and dates

Environment and Climate Change Canada publishes the [Environmental Offenders Registry](https://environmental-protection.canada.ca/offenders-registry/Home?lang=en) for corporate convictions under selected federal laws enforced by ECCC and Parks Canada. ECCC describes a [five-year registry scope](https://www.canada.ca/en/environment-climate-change/services/environmental-enforcement/important-information.html). Other enforcement measures, such as warnings or tickets, have different coverage. Counts represent exported rows associated with unique federal reference numbers in each edition. They cannot establish how many violations occurred in a province or a company’s current compliance.

The initial December 2, 2026 UTC capture found 291 rows in the [official workbook](https://environmental-protection.canada.ca/offenders-registry/Home/Export). Their conviction dates ranged from 2006-11-28 through 2026-09-10. Of these, 55 fell within 2021-12-02 through 2026-12-02 inclusive. The [lookup example](https://coolcode.ca/enforcementledger/results/fisheries-act-2024/) fixes the original edition and counts seven 2024 entries under the Fisheries Act pollution prevention category. A separate legislative-text search returns eight. The eighth is listed under “Other” and names the Fisheries Act in its details.

## Reproducing a capture

The [edition archive](https://coolcode.ca/enforcementledger/editions/) lists each snapshot’s check time, coverage, workbook row count, exact workbook SHA-256 and normalized JSON SHA-256. There is no publisher revision timestamp in the export used here. The check time is the UTC time Enforcement Ledger successfully retrieved and reconciled the sources. The Excel generator can produce different binary fingerprints for the same published facts. Identical normalized rows share a file. The raw workbook remains available from the federal source. The public snapshots include only the five-year selection of reported name, conviction date, offence location, court result, legislative details, derived Act labels and official reference.

The workbook has no federal reference field. The collector reconciles each in-window name and conviction date to a unique reference in the [federal HTML index](https://environmental-protection.canada.ca/offenders-registry/Home/Search). It verifies the full index row count, preserves name spelling in the exported data and stops on a missing or ambiguous match. It retains each reference as a separate entry. Acts are derived from the leading component of each pipe-separated legislative clause; one record can have several. An offence province describes the reported offence location. Names are never joined to parent entities or suppliers.

The edition comparison uses federal references. A recorded date can leave the later snapshot’s five-year range. A newer capture can also omit a reference whose former date is still in range. Neither observation alone documents why the federal publication changed. A reference present in both can have amended published fields. Every entry links directly to the source for context. The initial capture is an observation baseline, and earlier registry states cannot be reconstructed from it.

## Expand or customize

Select any edition, company, Act, province and dates directly in the lookup. The filters derive from the selected capture. The resulting link can be bookmarked to preserve the edition and filters. Network activity fetches public edition files. Search fields stay in the tab unless the visitor opens or shares a filtered link.

The worked example uses the pinned capture, exact Act label and conviction year in `web/guide.json`. If publishing a different legislative example, update the guide route and prose in `scripts/public_pages.py`, its links, and the browser checks. The original example’s linked edition remains available in `web/data/editions.json`. To collect a new edition install `python -m pip install -r scripts/refresh-requirements.txt` and run `python scripts/registry.py`. The collector writes only after validating the complete selection and resolving the source references. Failed CI refreshes leave the previously published data intact.

Run `node --test tests/*.test.mjs`, `python -m unittest discover -s tests -v` and `python scripts/build.py`, then serve `dist/` locally. For Chromium checks install `tests/browser-requirements.txt`, install Playwright Chromium and run `python tests/browser_smoke.py`. Set `CHROMIUM_PATH` to use an existing Chromium executable. After a validated push, GitHub Actions deploys Pages. A scheduled collector checks the workbook Fridays at 12:41 UTC and dispatches Pages after saving its capture. The independent watchdog checks the timestamp and in-window row count in `data/status.json`; the separate schedule guard checks collector enablement.

Contains information from Environment and Climate Change Canada’s Environmental Offenders Registry. [Government of Canada terms and conditions](https://www.canada.ca/en/transparency/terms.html).
