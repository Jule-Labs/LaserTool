# Scanlab CTB lens tables

Keep a lens's CTB and TXT files together, using the same filename stem. The TXT file supplies the lens name, focal length, aperture, calibration in field bits per millimetre and 3D flag. The binary table has no lens identifier. Two lenses can use identical binary maps with different calibration factors, so neither the bytes nor a matching focal length can identify the installed optics.

## Supported layout

The importer covers the two layouts observed in the WinLase LAN 5.1.11.14 lens library. CTB here refers to a scanner correction table, unrelated to CAD plot styles.

| Byte range, inclusive | Encoding | Meaning in file order |
|---|---|---|
| 0–8449 | 4,225 unsigned little-endian 16-bit integers | X plane, fast-changing coordinate |
| 8450–16899 | Same | Y plane, slow-changing coordinate |
| 16900–33945 | Extended 3D example only | Opaque extension, no 3D calibration inferred |

Each plane contains 65 rows of 65 samples. The index is row × 65 + column. Each sample stores an absolute biased value. Subtracting 32,768 gives a signed field reading. The uniform reference for grid index i is min(1,024 × i, 65,535). The last endpoint saturates because 65,536 cannot fit in the stored word. The maximum deviation statistic is the largest Euclidean distance of any node from this reference grid in bits. It does not measure optical error or predict positioning accuracy.

The upper bound on the nominal full field span is calculated as 65,536 / calfactor mm, counting field bins. Its signed endpoint coordinates are −32,768 / calfactor and +32,767 / calfactor mm. The actual usable field can be smaller. Job scale and scanner correction are separate operations. Never apply the sampled grid a second time to a job already corrected by a controller.

## Evidence and limits

| Evidence | Finding and confidence |
|---|---|
| All 32 matching pairs in the supplied lens directory | 31 ordinary tables have 16,900 bytes and one 3D example has 33,946. All centres are (32,768, 32,768). These are direct observations. |
| The supplied correction utility's example text and paired TXT | The example's 590 bit/mm factor agrees with its lens description. The managed lens configuration reader maps calfactor to KFactor. |
| Managed Scanlab table writer and reader in MarkerLibrary.NET 6.1.1.8 | The writer's X then Y ordering agrees with the observed grid slopes. The reader transposes indices and interchanges axes internally. The preview follows file order. The physical axis convention remains unverified. |
| Extended test lens | The prefix matches the two-plane layout. The managed reader attempts a third plane. The extension could fit two additional planes and 146 bytes, but one sample does not establish a general format. Treat it as inspection-only. |
| Managed correction configuration serializer | Internal correction bytes use three signed 32-bit planes. Raw CTB bytes cannot be substituted into that property. |

There is no observed signature or checksum on the ordinary tables. The importer accepts the two measured sizes and checks that TXT dimensionality matches. Adjacent steps along the primary axis must be 256–2,048 bits with absolute transverse changes below 256 bits. These are conservative recognition limits chosen for the observed family. Another vendor or rotated table may be valid elsewhere and rejected here. A successful import does not certify the CTB/TXT match, controller acceptance, working area, or hardware calibration.

Run `node --test tests/ctb.test.mjs` for synthetic parser tests. No vendor lens files are included.
