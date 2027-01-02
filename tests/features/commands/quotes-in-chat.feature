Feature: Quotes in chat

  @core @67/live-quote-commands
  Scenario: A VIP and a mod add quotes, and a viewer can't
    Given I am signed in to Twitch as "Comedymonkey"
    And I have 212 quotes
    And my category is "Minecraft"
    And it is "28 December 2026"
    When these people chat:
      | who        | says                                         |
      | Kettle_Kat | !quote add Mine.                             |
      | VipVera    | !quote add @Rookwood The moat is decorative. |
    Then ShowSteward answers only VipVera
    And ShowSteward says 'Quote #213 added: "The moat is decorative." said Rookwood' in chat
    And the quote "213" has:
      | what        | is                      |
      | The words   | The moat is decorative. |
      | Who said it | Rookwood                |
      | Game        | Minecraft               |
      | Date        | 28 Dec 2026             |
      | Added by    | VipVera                 |
    And Activity says "VipVera added quote 213"
    When ModMina says "!quote add Tea first. Then the boss." in chat
    Then the quote "214" has:
      | what        | is                        |
      | The words   | Tea first. Then the boss. |
      | Who said it | Comedymonkey              |

  @core @commands/ways-to-ask-for-a-quote
  Scenario Outline: Asking for a quote
    Given I have these quotes:
      | number | words                      | who said it | game          | date        |
      | 2      | Two.                       |             |               |             |
      | 14     | Tea first.                 | SubSam      | Just Chatting | 20 Jan 2026 |
      | 20     | Nobody touch the redstone. | Rookwood    |               |             |
    When Kettle_Kat says "<message>" in chat
    Then ShowSteward says '<answer>' in chat

    Examples:
      | message          | answer                                                            |
      | !quote 2         | #2: "Two."                                                        |
      | !quote 14        | #14: "Tea first." said SubSam, playing Just Chatting, 20 Jan 2026 |
      | !quotes 14       | #14: "Tea first." said SubSam, playing Just Chatting, 20 Jan 2026 |
      | !quote REDSTONE  | #20: "Nobody touch the redstone." said Rookwood                   |
      | !quote @rookwood | #20: "Nobody touch the redstone." said Rookwood                   |
      | !quote last      | #20: "Nobody touch the redstone." said Rookwood                   |
      | !quote dragon    | No quote has "dragon" in it.                                      |

  @core @commands/wait-between-quotes
  Scenario: Asking for quotes waits 10 seconds, adding one never does, and I can switch the quote commands off
    Given I have these quotes:
      | number | words |
      | 1      | One.  |
      | 2      | Two.  |
    And I have the command "!hello", with:
      | what          | is         |
      | Reply in chat | Hi, {user} |
    When Kettle_Kat says "!quote" in chat
    Then ShowSteward says one of these in chat:
      | words      |
      | #1: "One." |
      | #2: "Two." |
    When 2 seconds pass
    And VipVera says "!quote add Another one." in chat
    Then ShowSteward says 'Quote #3 added: "Another one." said MyChannel' in chat
    When 7 seconds pass
    And Rookwood says "!quote 15" in chat
    Then nothing is said in chat
    When 1 second passes
    And Rookwood says "!quote 15" in chat
    Then ShowSteward says "There's no quote #15." in chat
    When I turn off "Quote commands on"
    And 10 seconds pass
    And these people chat:
      | who        | says   |
      | Kettle_Kat | !quote |
      | Rookwood   | !hello |
    Then ShowSteward answers only Rookwood

  @core @77/quotes-hold-up
  Scenario: A quote with a link in it isn't kept
    Given I have no quotes
    And "Links" is on
    And "VIPs" is on
    When VipVera says "!quote add Visit example.com now" in chat
    Then Activity says "VipVera's quote was not added: a chat filter would catch it"
    And I have 0 quotes
    When Kettle_Kat says "!quote" in chat
    Then ShowSteward says "There are no quotes yet." in chat

  @core @commands/quotes-word-shared-with-a-counter
  Scenario: Only one thing answers to a word
    Given I have the quote "Tea first."
    And I have the counter "Deaths", with:
      | what    | is                     |
      | Count   | 12                     |
      | Command | !quotes                |
      | Reply   | Deaths so far: {count} |
    And I have the command "!quote", with:
      | what          | is           |
      | Reply in chat | Quote me not |
    When Kettle_Kat says "!quotes" in chat
    Then ShowSteward says "Deaths so far: 12" in chat
    And ShowSteward answers 1 time
    When Kettle_Kat says "!quote" in chat
    Then ShowSteward says "Quote me not" in chat
    And ShowSteward answers 1 time

  @core @commands/very-long-quote
  Scenario: A quote too long for one chat message
    Given I have the quote "1", with:
      | what      | is             |
      | The words | 495 characters |
    When Kettle_Kat says "!quote 1" in chat
    Then ShowSteward says it in one message of 500 characters, ending with "…"

  @core @commands/rehearsal-keeps-no-quote
  Scenario: A pretend viewer's quote isn't kept
    Given I am signed in to Twitch as "Comedymonkey"
    And I have no quotes
    And "Who can add quotes" is set to "Everyone"
    And I started a rehearsal
    When a pretend viewer says "!quote add Tea first." in chat
    Then the Chat panel says 'Quote #1 added: "Tea first." said Comedymonkey' 1 time
    And I have 0 quotes

  @screen @67/settings-and-words @77/who-can-add-quotes
  Scenario: I choose who can add quotes, and "In chat" follows it
    Given I have the role "Friend"
    And I am on the Quotes page
    When I choose "Mods" for "Who can add quotes"
    Then "!quote add @mossy_owl The moat is decorative." says "Mods and you"
    When I choose "VIPs" for "Who can add quotes"
    And I choose "Friend" for "Or anyone with"
    Then "!quote add @mossy_owl The moat is decorative." says "VIPs, mods and you, or anyone with Friend"
    When I go to another page and come back
    Then "!quote add @mossy_owl The moat is decorative." says "VIPs, mods and you, or anyone with Friend"
    And "Or anyone with" says "Friend"
    When I open the role "Friend"
    And I press "Delete"
    Then I am asked "Delete the role Friend?"
    And "Delete the role Friend?" says "!quote add"

  @screen @commands/quote-setting-refused
  Scenario: Quote settings I can't use are refused, and what was there is still used
    Given I am on the Quotes page
    When I add "two words" to "Also works as"
    Then I am told:
      | words                                                            |
      | "!two words" can't be a command: use letters, digits and _ only. |
    When I set "Wait between quotes" to "soon"
    And I set "The book is empty" to "/ban everyone"
    Then I am told:
      | words                                                                                                      |
      | Write a whole number of seconds, up to a day.                                                              |
      | ShowSteward does not send messages that start with / or . because Twitch would treat them as chat commands. |
    When I go to another page
    Then I am asked "Your changes to the wait between quotes aren't saved"
    When I answer "Leave anyway"
    Then I am asked "Your changes to the words for an empty book aren't saved"
    When I answer "Leave anyway"
    And I open the Quotes page
    Then my settings are:
      | setting             | is                       |
      | Wait between quotes | 10 seconds               |
      | The book is empty   | There are no quotes yet. |
    And "Also works as" says "!quotes"

  @screen @commands/insert-a-word-in-the-reply
  Scenario: I change what a quote says, and put the words back
    Given I am on the Quotes page
    When I type "Hey" in "Showing a quote"
    And I press "{user}"
    Then "Showing a quote" has the words "Hey{user}"
    When I set "Nothing found" to "Nope"
    And I press "Put the words back as they were"
    Then every reply on the page says what it said to begin with
    When I press "Remove !quotes"
    Then "Also works as" doesn't say "!quotes"

  @core @commands/my-own-words-for-a-quote
  Scenario: Quotes answer to another name, in my own words
    Given I have the quote "Tea first."
    And I have the command "!q", with:
      | what          | is     |
      | Reply in chat | Quack! |
    When I add "!saying" to "Also works as"
    And I set "Showing a quote" to "Quote {number}: {words}"
    And Kettle_Kat says "!saying 1" in chat
    Then ShowSteward says "Quote 1: Tea first." in chat
    When I add "!q" to "Also works as"
    Then I am told "!q is already used by the command !q."
    When Rookwood says "!q" in chat
    Then ShowSteward says "Quack!" in chat

  @core @commands/friend-adds-a-quote
  Scenario: Somebody with my role adds a quote, until I delete the role
    Given I have no quotes
    And Kettle_Kat has the role "Friend"
    And "Who can add quotes" is set to "Mods"
    And "Or anyone with" is set to "Friend"
    When Kettle_Kat says "!quote add Friends can add." in chat
    Then I have 1 quote
    When I delete the role "Friend"
    And these people chat:
      | who        | says            |
      | Kettle_Kat | !quote add Two. |
      | VipVera    | !quote add Two. |
      | ModMina    | !quote add Two. |
    Then ShowSteward answers only ModMina
    And I have 2 quotes
