#!/bin/bash
SP=$(cd "$(dirname "$0")" && pwd); T=$1
for C in A B C; do for R in 1 2 3; do "$SP/run-one.sh" $T $C $R & done; done; wait
