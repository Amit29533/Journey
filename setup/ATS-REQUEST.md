# Optional request for the owner of the ATS

The journey site works without this. It adds a link from each candidate in the ATS to their journey, and a way to copy the whole list. Only the ATS owner can do it. Replace `JOURNEY_ADDRESS` with the address of the site, then forward everything below the line.

---

Hi, could you add two small things to the candidate ATS? Open it in Claude, choose **Chat** and send this:

> Make two small additions to this ATS page. Do not change or delete any candidate record, and leave everything else as it is.
>
> 1. In the candidate panel, beside "Open LinkedIn", add a link named "View journey": a plain link that opens in a new tab and goes to `JOURNEY_ADDRESS/#p-` followed by the candidate's ID, for example `JOURNEY_ADDRESS/#p-Anthro0000`.
> 2. In the header, beside "+ Add candidate", add a button named "Copy candidates". It copies one JSON text to the clipboard: `{"candidates":[…]}`, where each candidate has only `id`, `name`, `email`, `headline`, `company`, `experience_years`, `location`, `stage`, `role`, `profile_score` and `linkedin`. Leave out phone numbers, notes and everything else. Include every candidate in the database, not only the ones on screen, and use the stage names shown on the page. Load the list before the click, because copying must happen directly in the click. Then show how many were copied. If copying is refused, show the text in a selected text box.

Please also send me the Gmail addresses of the people who can open the ATS, so the same people can open the journey site.
