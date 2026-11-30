#!/bin/bash
# shellcheck source=lib.sh
source ./lib.sh

x="a b"
echo $x
greet "world"
echo "$GREETING_COUNT"
if [ -n "$x" ];then
echo   yes
fi
