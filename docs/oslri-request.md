# OSLRI read-only access: draft email

To: OSLRI (address to be found on their site)
Status: draft, not sent

This is the remaining path, and it has not been sent.

**Subject:** Read-only catalog access for a small free library site

Hi,

I run Nomad Library, https://library.nomadovernormal.com. It's a free, no-ads, non-commercial site made by one person. It shows a public library's DVDs, Blu-rays and video games as one browsable shelf, with ratings, trailers and a watchlist. The catalog copy needs no accounts, holds or patron data, and we send you none of it.

Your catalogs answer our search API calls with "API requests from <address> are forbidden". So the site only links visitors to the Rhode Island catalog today. That works fine, but the site can't show the shelf itself.

If you allow it, access would be read-only and limited to the disc and game results. We identify honestly with the user agent NomadLibrary/1.0, send at most 1 request per second, never in parallel, and honour robots.txt. We would cache the results and refresh about every 2 days.

One thing to flag: we run the copy on GitHub Actions, whose runners don't have fixed addresses, so an IP allow list is hard for us. What would you accept instead? An API key, a fixed address we could use, a scheduled export, or a different arrangement?

We'll stop immediately on request, and we're glad to share exactly what we would request before anything runs.

Would any of those options work for you?

Thanks,
Nomad Library
https://library.nomadovernormal.com
