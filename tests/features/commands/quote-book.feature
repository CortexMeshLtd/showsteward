Feature: My quote book

  @screen @67/empty-book @67/quotes-from-firebot
  Scenario: My quote book is empty, and I bring my quotes from Firebot
    Given I have just installed ShowSteward
    And Firebot is open
    When I open the Quotes page
    Then the page says "Your quote book is empty"
    And I can press:
      | button                  |
      | Bring them from Firebot |
      | Add one                 |
    And I can't press "No gaps to close"
    And the list "In chat" has:
      | Typed in chat                                 | Who can            |
      | !quote                                        | Everyone           |
      | !quote 17                                     | Everyone           |
      | !quote castle                                 | Everyone           |
      | !quote last                                   | Everyone           |
      | !quote add @mossy_owl The moat is decorative. | VIPs, mods and you |
    And "Wait between quotes" is set to "10 seconds"
    And "Also works as" says "!quotes"
    When I press "Bring them from Firebot"
    Then the Import page opens
    And "From Firebot" is chosen
    And these are ticked:
      | part   |
      | Quotes |

  @screen @67/add-a-quote
  Scenario: I add a quote by hand
    Given I have no quotes
    And my category is "Minecraft"
    And it is "28 December 2026"
    And I am on the Quotes page
    When I press "Add a quote"
    Then "Game" has the words "Minecraft"
    And "Date" has the words "28 Dec 2026"
    When I type "The castle is load-bearing." in "The words"
    And I press "Add as quote 1"
    Then I am told "Quote 1 added"
    And "The castle is load-bearing." is in the list

  @screen @commands/new-quote-with-a-full-disk
  Scenario: A new quote my disk had no room for is there once, however often I add it
    Given I have no quotes
    And I am on the Quotes page
    When I press "Add a quote"
    And I type "The castle is load-baring." in "The words"
    And my disk is full
    And I press "Add as quote 1"
    Then the page says "Not saved: your disk is full"
    When my disk has room again
    And I type "The castle is load-bearing." in "The words"
    And I press "Add as quote 1"
    Then I am told "Quote 1 added"
    And I have 1 quote
    And "The castle is load-bearing." is in the list

  @screen @commands/quote-that-is-not-right
  Scenario Outline: A quote that isn't right yet
    Given I have no quotes
    And I am on the Quotes page
    When I press "Add a quote"
    And I fill in:
      | box       | words   |
      | The words | <words> |
      | Date      | <date>  |
    And I press "Add as quote 1"
    Then I am told "<why>"

    Examples:
      | words      | date        | why                                               |
      |            | 21 Dec 2026 | Write the words of the quote.                     |
      | Tea first. | yesterday   | Write the date as 21 Dec 2026, or leave it empty. |
      | Tea first. | 31 Feb 2026 | Write the date as 21 Dec 2026, or leave it empty. |

  @screen @67/firebot-quotes-list
  Scenario: The quotes that came from Firebot
    Given I brought the quotes "1, 2, 4, 6, 7, 8" from Firebot on 27 December
    When I open the Quotes page
    Then the page says:
      | words                                                                                       |
      | 6 quotes brought across from Firebot on 27 December                                         |
      | They keep their numbers, so !quote 17 still finds the same quote. New ones carry on from 9. |
      | 6 quotes, numbered 1 to 8                                                                   |
      | 3 and 5 were deleted, so those numbers are gaps.                                            |
    And my quotes are in the order "8, 7, 6, 4, 2, 1"
    When I press "What came across"
    Then "What came across" opens

  @screen @67/find-order-and-narrow
  Scenario: I look for a quote by its words, who said it or the game, and still save them all
    Given I have these quotes:
      | number | words                       | who said it | game          |
      | 6      | Tea first.                  | SubSam      | Just Chatting |
      | 7      | The castle is load-bearing. | Rookwood    | Minecraft     |
    And I am on the Quotes page
    When I type "castle" in "Find words, a name or a game"
    Then my quotes are in the order "7"
    When I type "ROOKWOOD" in "Find words, a name or a game"
    Then my quotes are in the order "7"
    When I type "minecraft" in "Find words, a name or a game"
    Then my quotes are in the order "7"
    When I type "zebra" in "Find words, a name or a game"
    Then the page says 'No quote has "zebra" in its words, name or game.'
    When I press "Save as CSV"
    And I save it in the folder "Downloads" as "quotes.csv"
    Then I am told "Saved quotes.csv to Downloads"
    And the file "quotes.csv" has:
      | Number |
      | 6      |
      | 7      |

  @core @commands/order-of-my-quotes
  Scenario Outline: I choose the order of my quotes
    Given I have these quotes:
      | number | who said it | date       |
      | 1      | Zed         | 2 Mar 2026 |
      | 2      | Amy         | 3 Mar 2026 |
      | 3      | Bob         | 1 Mar 2026 |
    And "Order" is set to "<before>"
    When I set "Order" to "<order>"
    Then my quotes are in the order "<listed>"

    Examples:
      | before       | order               | listed  |
      | By number    | Newest first        | 2, 1, 3 |
      | Newest first | Oldest first        | 3, 1, 2 |
      | Newest first | By number           | 1, 2, 3 |
      | Newest first | Who said it, A to Z | 2, 3, 1 |

  @screen @67/small-light-and-tab
  Scenario: The list fits a wide window and a small one with big text
    Given I am signed in to Twitch
    And I have these quotes:
      | number | words      | who said it | game          | added by |
      | 1      | Mind it.   | SubSam      | Just Chatting | ModMina  |
      | 3      | Tea first. | Rookwood    | Minecraft     | VipVera  |
    And "Theme" is set to "Light"
    And "Text size" is set to "125%"
    When the Studio is 1920 by 1080
    And I open the Quotes page
    Then the list has:
      | The words  | Who said it | Game          | Added by |
      | Tea first. | Rookwood    | Minecraft     | VipVera  |
      | Mind it.   | SubSam      | Just Chatting | ModMina  |
    When the Studio is 900 by 640
    Then "Minecraft · added by VipVera" is under "Rookwood"
    And nothing is cut off
    And the keyboard goes through these in order:
      | what                         |
      | Save as CSV                  |
      | Close the gaps               |
      | Add a quote                  |
      | Quote commands on            |
      | Find words, a name or a game |
      | Order                        |
      | More about quote 3           |
      | More about quote 1           |

  @screen @67/change-and-copy
  Scenario: I change a quote where it stands in the list, and copy its words
    Given I have these quotes:
      | number | words      | who said it |
      | 4      | Tea first. | Amy         |
      | 6      | Mind it.   | SubSam      |
    And I am on the Quotes page
    When I choose "Change it" in the menu of "Mind it."
    Then I can change:
      | what        |
      | The words   |
      | Who said it |
      | Game        |
      | Date        |
    And the page says "The number stays 6."
    And I can't press "Close the gaps", as "Finish changing quote 6 first."
    When I type "Rookwood" in "Who said it"
    And I press the key "Escape"
    Then "Mind it." says "SubSam"
    And the keyboard is on "More about quote 6"
    When I double-click "Mind it."
    And I type "Rookwood" in "Who said it"
    And I press the key "Enter"
    Then "Mind it." says "Rookwood"
    When I choose "Copy the words" in the menu of "Tea first."
    Then I have copied "Tea first."

  @screen @67/delete-and-close-gaps
  Scenario: Deleting a quote and closing the gaps ask first
    Given I have the quotes "1, 4, 5"
    And I am on the Quotes page
    When I choose "Delete" in the menu of "Quote 5"
    Then I am asked "Delete quote 5?"
    And "Delete quote 5?" says "The other quotes keep their numbers"
    And the keyboard is on "Keep it"
    When I answer "Keep it"
    And I choose "Delete" in the menu of "Quote 1"
    And I answer "Delete"
    Then I am told "Quote 1 deleted"
    When I press "Close the gaps"
    Then I am asked "Close the gaps in the numbers?"
    And "Close the gaps in the numbers?" says "Closing the gaps numbers them 1 to 2 in the same order: quote 4 becomes 1, and so on."
    And the keyboard is on "Keep the numbers"
    When I answer "Close the gaps"
    Then I am told "Quotes numbered 1 to 2"
    And I can't press "No gaps to close"

  @core @commands/deleted-quote-leaves-a-gap
  Scenario: The numbers of my quotes, with one deleted, one added and the gaps closed
    Given I have these quotes:
      | number | words |
      | 1      | One   |
      | 2      | Two   |
      | 3      | Three |
    When I delete the quote "2"
    And I add the quote "Four"
    Then my quotes are:
      | number | words |
      | 1      | One   |
      | 3      | Three |
      | 4      | Four  |
    When I delete the quote "4"
    And I add the quote "Five"
    Then the quote "4" has:
      | what      | is   |
      | The words | Five |
    When I close the gaps in the numbers
    And ShowSteward restarts
    Then my quotes are:
      | number | words |
      | 1      | One   |
      | 2      | Three |
      | 3      | Five  |
    And I can't close the gaps in the numbers, as "There are no gaps to close."

  @core @67/save-as-csv @commands/quotes-in-a-real-spreadsheet
  Scenario: I save my quotes for a spreadsheet
    Given I have these quotes:
      | number | words                   | who said it | game          | date        | added by |
      | 2      | =SUM(A1) is not a spell | Rookwood    | Minecraft     | 20 Jan 2026 | VipVera  |
      | 1      | Tea first.              | SubSam      | Just Chatting | 19 Jan 2026 | ModMina  |
      | 3      | "Café", she said, twice | SubSam      | Pokémon       | 21 Jan 2026 | ModMina  |
    When I save my quotes as CSV
    Then the file "quotes.csv" has:
      | Number | Words                   | Who said it | Game          | Date        | Added by |
      | 1      | Tea first.              | SubSam      | Just Chatting | 19 Jan 2026 | ModMina  |
      | 2      | '=SUM(A1) is not a spell | Rookwood    | Minecraft     | 20 Jan 2026 | VipVera  |
      | 3      | "Café", she said, twice | SubSam      | Pokémon       | 21 Jan 2026 | ModMina  |
    And a spreadsheet shows "=SUM(A1) is not a spell" as words, and never works it out

  @core @67/kept-in-set-up-file
  Scenario: My quotes only go in a file I meant them for
    Given I have the quote "Tea first."
    When I make the set-up file "show.showsteward" with "Quotes and viewer points" ticked
    Then "Tea first." is in the file "show.showsteward"
    When I make the set-up file "for a friend.showsteward" with all but "Quotes and viewer points" ticked
    Then "Tea first." isn't in the file "for a friend.showsteward"
    When I make the support bundle "help.zip"
    Then "Tea first." isn't in the file "help.zip"

  @screen @77/quotes-signed-out
  Scenario: Nobody is signed in to Twitch
    Given the channel "Comedymonkey" has the quote "Tea first."
    And the channel "OtherStreamer" has the quote "Mind it."
    And I signed in to Twitch as "OtherStreamer"
    And I disconnected Twitch
    When I open the Quotes page
    Then the page says "You're not signed in to Twitch"
    And the page says "These are the quotes of the channel you signed in to last. Each channel you sign in to has its own quote book."
    And I can press "Sign in"
    And the list has:
      | The words |
      | Mind it.  |
