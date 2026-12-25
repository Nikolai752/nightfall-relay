Exact user-provided source-only TAR fixtures for migration tests. These are historical experimental releases, not runtime backups, credentials, or firmware. Independently verified SHA-256:
- alpha9: b1b3107971bc794a495ca8476d87d1a98acb488a4d1c7c9d3d3d736e6b4d4983
- alpha13: 4606d02f56ab757ba5f64a0b6edb49c397fddcd85f19cfe220accabe2dda6114

The alternative signed-update alpha6 is reconstructed from exact commit abf58884ad23ddb35b932a1406bd7b2a045099cf; alpha5 from bb0f4c0. The fork alpha6/7/8/10/11/12 are represented by historical full-file manifests supplied with alpha13, but their independent archives were not available here.

- alpha1: 7e67c522c203207d4c197be089cceb4147d5e01e14fb630bda1f872120d1311d
- alpha2: 08d9877a25c2479988e1f90213b8b306df304192e21d63fd28dec2e117efe679
- alpha3: ae32ea9ae21d1dcfc31a84a0d4bed5bab6bda33256aac722580312b4ef3daddc
- alpha4: 509085e0133465216f1039be9ff32fccd5dda3271c753d986a00e315c49588ec

The two exact owner-supplied alpha18 source-only archives share a release version but differ in four runtime files. Both independently verified packages are migration fixtures, not a byte-level mixture.
- alpha18-owner: 99865b72ab4d17bd0befa9649996f175438b82184f13ec69a49050a432000bed
- alpha18-other: 56cdd7aaed555f3e1afa134dabe566109d26fcfbdf26bb5edce881fa3f1a5c9a
- alpha17: 6058b9be2cea482795f1d87b265107e213c52339ac9091edd225e8ce87945d72, reconstructed from 9031941.

- alpha23: db7335b5df5d8ee97a9c75348d252d67a791674f81373a709faea3d060781453, reconstructed from f27be6eb2b0add82c4dc46f5fae35999225057f2.
- alpha25: ae82295de095fb215ce49189451611e6989a81846bd68ec24762e3047a7be65c, exact owner-provided source-only archive; contains only project payload/docs, full-file digests and the same public verification key as alpha23. No private machine/network state.
