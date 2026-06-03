## Unresolved

At the moment the the reef dataset that we training and validating on covers covers northern coastal Australia and the Coral Sea. The main satellite image layers cover most of the study are except the Coral Sea. This means that if a question if on the Coral Sea the user will just see a blank map and they need to know that they should switch map layers to view the data. I was hoping to change the default image style (assuming the user has not gone to the question before) to be dependent on the RegionName from the Aus-Features-stratification-regions dataset. This information is already displayed in the top panel of the question. We need the default image style to be cs-s2-r1-deepfalse if the RegionName is 'Coral Sea', for everwhere else it should be s2-alltide.
Did not fix. Abandonned fix after two attempts. Cost: Opus 4.6 - 110 credits


## Resolved
1. The downloaded GeoJSON file has the date of 2026-06-01 even though it is 2026-06-02 8:14 AM +10 UTC, which makes me think that it is not using local time. Fix: Don't use ISOString

2. I have a problem with one of the tutorial BPP questions that might be symptomatic of an issue that might arise in validation. http://localhost:8080/#/q/tutorial/2/15 uses ReefID: R-9140-958 and RA_ID: RA-U-02-009. This corresponds to a coral cay that is surrounded by a coral reef (R-9140-951). The reference area and the initial placement of the boundary position points all look reasonable. However the black indicator dots show the boundary of the surrounding reef (R-9140-951) and the answer is evaluated against the outer reef R-9140-951, not the reef indicated in batch-allocations R-9140-958. I am guessing that this has something to do with the surrounding reef being injected into the question because it intersect the bounding box. Looking at the labels I see that the outer reef R-9140-951 was labels as 1 and the cay (R-9140-958) as 2. I am not sure if the primary reef should always be 1 or not, but it sees that the BPP might be making some assumption that the primary reef is 1 rather than ensuring that the reef being evaluated corresponds to the one specific in batch-allocations. Fix cost: Opus 4.6 - 120 credits


3. The current GeoJSON export from the validation has the following format. The boundary-points are associated with a reference area (ID is RA_ID such as RA-V-01-001), which is associated with a primary reef (ID is ReefID such as R-9141-287). The reference area corresponds to a question and all the answers associated with that question. It is then associated with a primary reef which can be found using the ReefID.
"features": [
    {
      "type": "Feature",
      "geometry": {
        "type": "Point",
        "coordinates": [
          149.67603059479555,
          -15.753930092293567
        ]
      },
      "properties": {
        "obsType": "feature-assessment",
        "batchNumber": 1,
        "featureIndex": 0,
        "RA_ID": "RA-V-01-001",
        "ReefID": "R-9141-287",
        ...
      }
    },
    {
      "type": "Feature",
      "geometry": {
        "type": "Point",
        "coordinates": [
          149.6765242780844,
          -15.75448614726619
        ]
      },
      "properties": {
        "obsType": "boundary-point",
        "batchNumber": 1,
        "featureIndex": 0,
        "ReefID": "RA-V-01-001",
        "pointIndex": 1
      }
    }
The problem is that the boundary-point is connected to the reference area using the reference area ID (RA-V-01-001), but the attribute is called "ReefID". This is the wrong name for that attribute. I want to fix this, but I don't want to loose all the existing validation data that has already been gather. We need to swap the name of the ID attribute for the boundary-point features in the LocalStorage and the export process. An alternative is that we can export the data with the current version, use find and replace to change the attribute name, then reupload the data. Or we could increment the app version and have an approach that reads the attribute based on the app version. Does the localStorage have a version number? 
Fix cost: Opus 4.6 - 184 credits