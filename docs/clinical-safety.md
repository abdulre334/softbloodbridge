---
title: Clinical safety
description: What the software refuses to do, what it blocks, and what you must check before clinical use.
order: 5
audience: user
---

SoftBloodBridge helps qualified staff keep records. It does not make medical decisions, is not certified, and claims no regulatory compliance.

## What the software will never do by itself

- Declare a donor eligible. A person records each screening decision. A collection needs a cleared screening from the same 24 hours.
- Release a unit. An authorized person confirms each release under their own name.
- Approve a transfusion. Compatibility lists use ABO/Rh only and are suggestions.
- Replace crossmatching, antibody screening or any other test.

## What it blocks

| Situation | Result |
|---|---|
| Required tests are missing, unverified or reactive | Unit stays in quarantine. A database rule also refuses it. |
| The same technician records and verifies | Refused, unless the organization turns this check off |
| Verified typing differs from the label | Units go back to quarantine and are relabelled with the verified group |
| Repeat test ordered, or reactive result after release | Stocked units are pulled back, wherever they are. Holders of issued units get a look-back alert. |
| Unit has expired | Disappears from stock at that moment. Cannot be reserved, sent or issued. |
| Red cells or whole blood without a compatible crossmatch | Cannot be issued, unless the organization turns this check off |
| A different blood group is chosen | Needs confirmation that a qualified person reviewed it |

## Defaults to review locally

Shelf life (whole blood 35 days, red cells 42, plasma 365, platelets 5), required tests (ABO/Rh, HIV, HBsAg, HCV, syphilis), 90 days between donations, and alert levels are **starting values, not recommendations**. Set them to your national rules and storage methods under *Profile and settings*.

## Not covered in this version

- ISBT 128 labels. The printed Code 39 label is for internal tracking.
- Laboratory analyser and hospital system interfaces (HL7, FHIR).
- Antibody screening, extended phenotypes, irradiation, washing and pooling.
- Temperature sensors. Transport temperatures are typed in.
- Transfusion reactions and bedside vital signs.

## Before clinical use

1. Have your regulator and medical director review the system.
2. Validate each workflow with your own procedures, and keep the evidence.
3. Decide who holds each role. Laboratory, release and issue permissions belong to qualified staff only.
4. Prepare a paper procedure for power and computer failures.
5. Test backups and restoring.
