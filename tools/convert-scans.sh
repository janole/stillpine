#!/bin/sh
# Run from the repository root with the downloaded PNG maps in an external directory.
set -eu
source_dir=${1:?Pass the directory of extracted 1K maps}
scratch=$(mktemp -d)
trap 'rm -f "$scratch/input.png"; rmdir "$scratch"' EXIT
mkdir -p public/scans

encode() {
    output=$1
    shift
    basisu -ktx2 -mipmap -mip_slow -max_threads 1 -file "$scratch/input.png" \
        -output_file "public/scans/$output.ktx2" "$@"
}

# Inputs in order: role, colour, OpenGL normal, AO, roughness, displacement.
convert_set() {
    magick "$source_dir/$2" -strip -depth 8 "PNG24:$scratch/input.png"
    encode "$1-colour" -q 220
    magick "$source_dir/$3" -strip -depth 8 "PNG24:$scratch/input.png"
    encode "$1-normal" -uastc -normal_map -mip_renorm
    # Keep the samples linear. Take one channel even when a greyscale map is stored as RGB.
    magick "$source_dir/$4" "$source_dir/$5" "$source_dir/$6" -channel R -separate \
        +channel -set colorspace sRGB -combine -strip -depth 8 "PNG24:$scratch/input.png"
    encode "$1-surface" -uastc -linear
}

ambient() {
    base=${2}_1K-PNG
    convert_set "$1" "${base}_Color.png" "${base}_NormalGL.png" \
        "${base}_AmbientOcclusion.png" "${base}_Roughness.png" "${base}_Displacement.png"
}

ambient litter Ground077
ambient gravel Gravel009
ambient mud Ground083
ambient birch Bark009
ambient moss Moss001
ambient rock Rock026
convert_set pine pine_bark_diff_1k.png pine_bark_nor_gl_1k.png \
    pine_bark_ao_1k.png pine_bark_rough_1k.png pine_bark_disp_1k.png
