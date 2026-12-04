import { BlogPage, blogMetadata } from "@/components/blog/blog-index";

export const dynamic = "force-dynamic";
type Props = { searchParams: Promise<{ category?: string }> };

export function generateMetadata() {
  return blogMetadata("ja");
}

export default function Page(props: Props) {
  return BlogPage("ja", props);
}
