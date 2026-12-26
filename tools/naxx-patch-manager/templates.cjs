'use strict';
const templates=[
  {
    "id": "general",
    "label": "General change",
    "source": "# [Change heading]\n## Overview\n[Describe the change]\n## Player impact\n[Explain who is affected]\n"
  },
  {
    "id": "class-balance",
    "label": "Class / ability balance",
    "source": "# [Class — ability]\n## Previous behaviour\n[Describe previous behaviour]\n## New behaviour\n[Describe the approved change]\n## Player impact\n[Explain the practical effect]\n"
  },
  {
    "id": "dungeon-raid",
    "label": "Dungeon / raid update",
    "source": "# [Instance — encounter or feature]\n## Changes\n[Describe the implemented changes]\n## Requirements and rewards\n[Describe confirmed requirements or rewards]\n"
  },
  {
    "id": "playerbots",
    "label": "Playerbot update",
    "source": "# [Playerbot feature]\n## Behaviour\n[Describe the implemented behaviour]\n## Compatibility\n[Describe verified limitations]\n"
  },
  {
    "id": "progression",
    "label": "Progression update",
    "source": "# [Progression feature]\n## Eligibility\n[Describe approved eligibility]\n## Unlocks\n[Describe confirmed unlocks and restrictions]\n"
  },
  {
    "id": "maintenance",
    "label": "Maintenance / bug fix",
    "source": "# [Issue or maintenance heading]\n## Problem\n[Describe the problem]\n## Resolution\n[Describe the implemented fix]\n## Player impact\n[Describe confirmed effects]\n"
  },
  {
    "id": "client",
    "label": "Client update",
    "source": "# [Client feature]\n## Changes\n[Describe the client changes]\n## Installation\n[Describe verified installation requirements]\n"
  }
];
module.exports=Object.freeze(templates.map(x=>Object.freeze(x)));
