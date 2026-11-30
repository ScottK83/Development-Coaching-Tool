# Year-end scoring formula (2026)

How the app turns five KPIs into On Track/Exceptional, On Track/Successful or Off Track.
The numbers live in `modules/metric-profiles.module.js` (`RATING_BANDS_BY_YEAR`) and the
tier cutoffs in `modules/center-ranking.module.js`. If a band changes, change it there and here.

## Step 1: score each KPI 3, 2 or 1

Use year-to-date figures. Round percentages and hours to 1 decimal and seconds to a whole
number before scoring.

| KPI | 3 | 2 | 1 |
|---|---|---|---|
| Schedule Adherence | 94.5% or higher | 92.5% to 94.4% | below 92.5% |
| Average Handle Time | 414 sec or lower | 415 to 434 sec | above 434 sec |
| Rep Satisfaction | 84% or higher | 81.5% to 83.9% | below 81.5% |
| Overall Sentiment | 90% or higher | 87.5% to 89.9% | below 87.5% |
| Reliability | 17.9 hrs or lower | 18.0 to 24.0 hrs | above 24.0 hrs |

## Step 2: average the scores

| KPI Score (average) | Total out of 15 | Tier |
|---|---|---|
| 2.8 or higher | 14 to 15 | On Track/Exceptional |
| 1.8 to 2.79 | 9 to 13 | On Track/Successful |
| below 1.8 | 8 or less | Off Track |

- A KPI with no data is left out, and the rest are averaged.
- Rep Satisfaction with fewer than 3 surveys counts as no data.

## Paste-ready version (for Copilot)

```
Score each of 5 KPIs as 3, 2 or 1, using year-to-date figures.
Round percentages and hours to 1 decimal and seconds to a whole number before scoring.

Schedule Adherence (%): 3 if >= 94.5; 2 if >= 92.5; else 1
Average Handle Time (sec): 3 if <= 414; 2 if <= 434; else 1
Rep Satisfaction (%): 3 if >= 84; 2 if >= 81.5; else 1
Overall Sentiment (%): 3 if >= 90; 2 if >= 87.5; else 1
Reliability (hours): 3 if <= 17.9; 2 if <= 24; else 1

KPI Score = average of the scores (1.0 to 3.0).
If a KPI has no data, leave it out and average the rest.
Rep Satisfaction with fewer than 3 surveys counts as no data.

Tier:
KPI Score >= 2.8 -> On Track/Exceptional
KPI Score >= 1.8 -> On Track/Successful
below 1.8 -> Off Track
```
