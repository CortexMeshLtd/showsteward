Feature: ShowSteward's language, clock and currency

  @screen @32b/languages-and-currency @32b/american-spelling @32b/american-titles-and-names
  Scenario: ShowSteward's own words follow the language I choose, at once
    Given ShowSteward was built on "9 December 2026"
    And my donations are in "pounds"
    When I open the General page
    Then "Language" is set to "English (United Kingdom)"
    And I can choose these for "Language":
      | choice                   |
      | English (United Kingdom) |
      | English (United States)  |
    And the page says:
      | words                                                 |
      | More languages will be added over time.               |
      | Pounds (£). Set in Integrations, with your donations. |
    And these buttons open:
      | button       | opens                 |
      | Integrations | the Integrations page |
    When I choose "English (United States)" for "Language"
    Then these pages say:
      | page                 | words                                    |
      | Appearance           | Accent color                             |
      | About and support    | built December 9, 2026                   |
      | Licences and notices | About and support › Licenses and notices |
    When I open the Licences and notices page
    Then the page's title is "Licenses and notices"
    When I open "FFmpeg"
    And I press "Copy"
    Then I am told "License text copied"
    When I open the General page
    And I choose "English (United Kingdom)" for "Language"
    Then these pages say:
      | page                 | words                                    |
      | Appearance           | Accent colour                            |
      | About and support    | built 9 December 2026                    |
      | Licences and notices | About and support › Licences and notices |

  @screen @shell/what-others-wrote-stays
  Scenario: What others and I wrote stays as it was written
    Given Kettle_Kat said "my favourite colour" in chat
    And I have the counter "Colour count"
    And the follow alert has:
      | what       | is              |
      | First line | What an honour! |
    When I choose "English (United States)" for "Language"
    Then these pages say:
      | page          | words               |
      | the dashboard | my favourite colour |
      | Counters      | Colour count        |
    When I open the follow alert
    Then "First line" has the words "What an honour!"

  @screen @32b/twelve-hour-clock
  Scenario Outline: Times are written by the clock and the language I chose
    Given "Language" is set to "<language>"
    And it is "<now>"
    And I am live
    When I choose "<clock>" for "Clock"
    And I open the Diagnostics page
    And I press "Run checks again"
    Then these pages say:
      | page          | words                |
      | Diagnostics   | checked at <written> |
      | the dashboard | <written>            |

    Examples:
      | language                 | now   | clock   | written  |
      | English (United Kingdom) | 20:45 | 24-hour | 20:45    |
      | English (United Kingdom) | 20:45 | 12-hour | 8:45 pm  |
      | English (United States)  | 20:45 | 24-hour | 20:45    |
      | English (United States)  | 20:45 | 12-hour | 8:45 PM  |
      | English (United Kingdom) | 00:05 | 24-hour | 00:05    |
      | English (United Kingdom) | 00:05 | 12-hour | 12:05 am |
