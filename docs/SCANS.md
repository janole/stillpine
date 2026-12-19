# Material scans

Every preset uses procedural materials. Choose **Material library → preload scans**
in the techniques panel or open `?fx=scans:preload` to fetch and upload all
seven sets before the first frame. This tests the pipeline and supplies maps to
layers without changing the shading. A failed batch leaves the walk procedural.

## Licence ledger

All five maps in each row are [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
See the [ambientCG licence](https://docs.ambientcg.com/license/) and
[Poly Haven licence](https://polyhaven.com/license). Each link identifies the
original download. The role is the filename prefix in `public/scans/`.

| Role | Source | Licence |
| --- | --- | --- |
| litter | [ambientCG Ground077](https://ambientcg.com/a/Ground077) | CC0 1.0 |
| gravel | [ambientCG Gravel009](https://ambientcg.com/a/Gravel009) | CC0 1.0 |
| mud | [ambientCG Ground083](https://ambientcg.com/a/Ground083) | CC0 1.0 |
| pine | [Dimitrios Savva, Pine Bark on Poly Haven](https://polyhaven.com/a/pine_bark) | CC0 1.0 |
| birch | [ambientCG Bark009](https://ambientcg.com/a/Bark009) | CC0 1.0 |
| moss | [ambientCG Moss001](https://ambientcg.com/a/Moss001) | CC0 1.0 |
| rock | [ambientCG Rock026](https://ambientcg.com/a/Rock026) | CC0 1.0 |

Bark009 supplies pale peeling bark for birches. ambientCG does not specify the
tree species.

## Rebuild

From the repository root, put the original 1K PNG maps in an external directory.
The commands below need curl, unzip, ImageMagick 7 (`magick`, tested with
7.1.2-18) and Basis Universal `basisu` 1.16.3 with Zstandard (tested with the
macOS arm64 binary from `@gpu-tex-enc/basis@1.16.4`). Normal builds need none
of these tools or downloads.

```sh
set -e
maps=$(mktemp -d)
for id in Ground077 Gravel009 Ground083 Bark009 Moss001 Rock026; do
    curl -fL "https://ambientcg.com/get?file=${id}_1K-PNG.zip" -o "$maps/$id.zip"
    unzip -q "$maps/$id.zip" '*_*.png' -d "$maps"
done
for map in diff nor_gl ao rough disp; do
    file="pine_bark_${map}_1k.png"
    curl -fL "https://dl.polyhaven.org/file/ph-assets/Textures/png/1k/pine_bark/$file" -o "$maps/$file"
done
sh tools/convert-scans.sh "$maps"
```

Each set has 11 wrapping mip levels from 1024² to 1², with 8-bit source channels.
Use the same UVs for all three maps. KTX2Loader leaves the first row at v=0.

| Suffix | Encoding | Samples |
| --- | --- | --- |
| `-colour.ktx2` | ETC1S | sRGB base colour |
| `-normal.ktx2` | UASTC + Zstandard | Linear tangent-space OpenGL (+Y), renormalized mips |
| `-surface.ktx2` | UASTC + Zstandard | Linear R occlusion, G roughness, B relative height |

The 21 KTX2 files total 19,888,487 bytes. Vite bundles three.js's KTX2Loader
and its local [Basis Universal transcoder](https://github.com/BinomialLLC/basis_universal)
([Apache 2.0](../public/basis-license.txt)) on demand. On the preload path,
`stillpine.scans` reports the number of textures, elapsed milliseconds from
loader import through upload submission and total transcoded mip bytes.
This measures texture payload for the chosen GPU format. Driver padding,
worker memory and CPU copies are excluded.
