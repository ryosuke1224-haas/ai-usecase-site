# What is an API, and why does it matter when you delegate work to AI?

Imagine that every morning you open a sales system, copy yesterday’s totals, and put them into a spreadsheet. Asking AI to explain the totals is one task. Asking it to retrieve them tomorrow is another. For the second task, the software running the AI needs a way to request the data.

## The menu for a business system

An API is an agreed way for software to make a request and receive a response. A restaurant menu is a useful comparison. You can order what the kitchen offers, and you know what information to give when you order. An API can offer a request such as “list orders for this date.” It can also offer an action such as “create an invoice,” with different permissions and consequences.

The application connecting the AI to that API still has work to do. It decides which tools to expose, checks the request, and handles errors. A model that asks for the wrong date can still get a perfectly valid answer to the wrong question.

## Start with one read-only request

Choose a report someone already checks. Write down the fields they need, who can see them, and what the system should do if the data is incomplete. Ask a colleague to compare the resulting brief against the original report before scheduling it. Add the ability to change records only if there is a clear business reason and an approval step.

The [Atlas API directory](/ja/apis) can help you identify integrations to investigate. It is a Japanese-language reference. Use the vendor’s current documentation to verify the permissions and fields your workflow needs.
