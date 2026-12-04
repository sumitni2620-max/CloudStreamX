import { CloudMoviesCarousel } from "@/components/CloudMoviesCarousel";
import { FeaturedCarousel } from "@/components/featured-carousel";
import { LastWatchedSeries } from "@/components/User/LastWatchedSeries";

export default function HomeFeature() {
  return (
    <>
      <FeaturedCarousel />
      <CloudMoviesCarousel />
      <LastWatchedSeries />
    </>
  );
}
