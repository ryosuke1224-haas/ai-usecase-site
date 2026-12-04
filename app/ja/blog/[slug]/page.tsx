import { BlogPage, blogMetadata } from "@/components/blog/blog-article";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ slug: string }> };

export function generateMetadata(props: Props) {
  return blogMetadata("ja", props);
}

export default function Page(props: Props) {
  return BlogPage("ja", props);
}
