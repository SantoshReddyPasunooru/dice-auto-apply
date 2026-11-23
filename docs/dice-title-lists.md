# Dice title lists

Hard-exclude titles skip immediately. The job description cannot save them.

Hard-include titles pass the title gate and still go through years, level, clearance, exclude words, and embeddings.

Titles on neither list continue through the rest of the pipeline.

The bot also appends learned exclude phrases to each Dice profile's `title_lists_learned.md` after the same title family is skipped for low relevance on 3 different job URLs. Generic titles like `software engineer` are never auto-added. Include titles are never auto-excluded.

Edit the seed lists here. One phrase per line. Match is whole words or phrases in the title, case-insensitive.

## Hard exclude

- servicenow
- pega
- sap
- salesforce
- workday
- oracle
- netsuite
- sharepoint
- mainframe
- cobol
- as400
- peoplesoft
- hyperion
- informatica
- tibco
- siebel
- guidewire
- mendix
- outsystems
- wordpress
- magento
- shopify
- dynamics 365
- ios
- android
- php
- ruby
- coldfusion
- delphi
- jotform
- mule
- abap
- salesforce admin
- workday hcm
- oracle ebs
- sharepoint admin
- mainframe developer
- cobol developer
- ios developer
- android developer
- php developer
- wordpress developer

## Hard include

- forward deployed engineer
- forward deployment engineer
- applied scientist
- gen ai engineer
- generative ai engineer
- llm engineer
- machine learning engineer
- ml engineer
- ai engineer
- mlops engineer
- rag engineer
- ai/ml engineer
- prompt engineer
