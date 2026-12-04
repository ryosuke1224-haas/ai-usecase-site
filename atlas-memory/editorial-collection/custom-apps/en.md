# Building a custom business app with AI when you are not a developer

A customer requests a quote. Someone copies the request into a sheet, checks what information is missing, and tells the sales team. Before asking AI to build an app for the whole process, pick a single outcome: show which quote requests still need a human reply.

## Define the test before asking for code

Describe the person using the app, the input they give it, and the decision the screen should help them make. Sketch a short list with a status beside each request. Use made-up entries, including a duplicate, an incomplete request, and one assigned to another team. Write down what should happen to each entry.

Ask AI for a prototype with those examples. Try to break it. Can one user see requests that belong to another team? Does submitting twice create two records? Can you recover a request closed by mistake? Keep the prototype away from live customer data and automatic messages while these questions are unresolved.

## Choose a small first release

Use the prototype with one colleague in a test environment. Ask a qualified reviewer to check access control, data handling, and the recovery plan before connecting any production system. The [Atlas Workflow Ideas directory](/ja/workflow-ideas) offers Japanese-language examples you can use to find a bounded first workflow. The app can start as a tool for deciding what to handle next, with sending and record updates added later if the team needs them.
