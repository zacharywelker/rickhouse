# Natural Earth administrative regions

`admin1.json.gz` comes from Natural Earth’s public-domain 1:10m Admin 1
States and Provinces dataset, version 5.1.1.
[Source dataset](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-1-states-provinces/)
and [terms of use](https://www.naturalearthdata.com/about/terms-of-use/).

Unzip the dataset into a directory and run this from the repository root.

```sh
npm run regions:build -- /path/to/unzipped/dataset
```

The build simplifies outer polygon rings at a tolerance of 0.03 degrees and
rounds coordinates to two decimals. It keeps finer coordinates when rounding
would erase a region’s largest ring. The compressed file must stay under 2 MiB.
