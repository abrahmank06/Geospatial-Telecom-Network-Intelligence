# Snapshot relationships

All keys are strings within 2025Q1 v1. Include the snapshot in cache keys and any future cross-quarter joins. D and E IDs identify clusters only within their fitted run.

```mermaid
erDiagram
    REGIONS ||--|{ DISTRICTS : contains
    DISTRICTS ||--o{ UNITS : dominant
    DISTRICTS ||--o{ CHILDREN : assigned
    UNITS ||--|{ CHILDREN : owns
    CHILDREN ||--|| FOOTPRINTS : clipped
    UNITS ||--o| EVIDENCE : eligible
    EVIDENCE ||--o| CASES : audited
    PRIMARY o|--|{ CHILDREN : D
    EXPLORATORY o|--|{ CHILDREN : E
    PRIMARY ||--|| D_STABILITY : compares
    EXPLORATORY ||--|| E_ANOMALY : summarizes
    EXPLORATORY ||--|{ E_SUPPORT : includes
    EVIDENCE ||--o| E_SUPPORT : contributes
    EVIDENCE }o--o{ TAG_DEFINITIONS : matches
    PRIMARY }o--o{ TAG_DEFINITIONS : matches
    EVIDENCE }o--o{ FRONTIERS : belongs
    PRIMARY }o--o{ FRONTIERS : belongs
    METHODOLOGY ||--o{ TAG_DEFINITIONS : defines
    METHODOLOGY ||--o{ FRONTIERS : defines
    METHODOLOGY ||--o{ OVERVIEW : describes
    METHODOLOGY ||--o{ D_SENSITIVITY : documents
    METHODOLOGY ||--o{ E_SENSITIVITY : documents
    UNITS {
        string quadkey PK
        string district_id FK
    }
    CHILDREN {
        string source_quadkey PK
        string adaptive_key FK
        string district_id FK
        string d_hotspot_id FK
        string e_hotspot_id FK
    }
    PRIMARY {
        string hotspot_id PK
    }
    EXPLORATORY {
        string hotspot_id PK
    }
    OVERVIEW {
        string scope PK
        string id PK
    }
```

The diagram treats methodology as one snapshot catalogue. Definitions and frontiers are conceptual lists within it. Their many-to-many relationships are stored as nullable flags on evidence and D. Overview groups children and parents by country, region or district. Child rows implement parent–hotspot membership without a separate many-to-many file. A child may have neither, either or both hotspot IDs. A parent can contribute to several D clusters. Area and population belong to clipped child footprints. Administrative boundaries own no measured totals. See [field definitions](data_contracts.md).
