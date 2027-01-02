Feature: What the chat filters catch, and what they don't

  Background:
    Given I am signed in to Twitch as "comedymonkey"

  @core @49/ordinary-chat-not-links
  Scenario: Ordinary chat is left alone with every filter on
    Given my settings are:
      | setting    | is |
      | Swearing   | on |
      | Links      | on |
      | Capitals   | on |
      | Emote spam | on |
    When these people chat:
      | who        | says                               |
      | Kettle_Kat | That was close. gg                 |
      | Kettle_Kat | That was close. gg                 |
      | Kettle_Kat | That was close. gg                 |
      | Kettle_Kat | Great stream. Online now           |
      | Kettle_Kat | is that on battle.net?             |
      | Kettle_Kat | the dot com bubble                 |
      | Kettle_Kat | v1.2.3 is out, wait...what         |
      | Kettle_Kat | HAPPY BIRTHDAY                     |
      | Kettle_Kat | LOL OMG                            |
      | Kettle_Kat | KEKW KEKW                          |
      | Kettle_Kat | これはとても長いメッセージですよね |
    Then no message is deleted
    When Kettle_Kat says "example.com" in chat
    Then Kettle_Kat's message is deleted
    And Kettle_Kat isn't timed out

  @core @chat/links-caught
  Scenario Outline: Which links are caught
    Given "Links" is on
    And I have the command "!discord", with:
      | what          | is                                  |
      | Reply in chat | discord.gg/cosy and cosy.example.org |
    When Kettle_Kat says "<words>" in chat
    Then Kettle_Kat's message <does>

    Examples: However they are written
      | words                 | does       |
      | https://example.com/a | is deleted |
      | look at example.com   | is deleted |
      | www.example.com       | is deleted |
      | example dot com       | is deleted |
      | example(.)com         | is deleted |
      | example . com         | is deleted |

    Examples: YouTube, Twitch clips and my own pages are allowed from the start, and nothing that only looks like them
      | words                           | does          |
      | https://youtube.com/watch?v=1   | stays in chat |
      | https://m.youtube.com/watch?v=1 | stays in chat |
      | youtu.be/abc                    | stays in chat |
      | https://clips.twitch.tv/Cosy    | stays in chat |
      | twitch.tv/comedymonkey          | stays in chat |
      | discord.gg/cosy                 | stays in chat |
      | cosy.example.org                | stays in chat |
      | youtube.com.example.net/x       | is deleted    |
      | notyoutube.com/x                | is deleted    |
      | twitch.tv/somebody              | is deleted    |
      | twitch.tv/comedymonkey2         | is deleted    |
      | discord.gg/other                | is deleted    |
      | youtube.com/a and example.com   | is deleted    |

  @core @chat/site-taken-off
  Scenario: Changing which links are caught
    Given "Links" is on
    And "Sites anyone can link to" has "youtube.com"
    When I take "youtube.com" off "Sites anyone can link to"
    And Kettle_Kat says "https://youtube.com/watch?v=1" in chat
    Then Kettle_Kat's message is deleted
    When I add "https://www.youtube.com/" to "Sites anyone can link to"
    And Rookwood says "https://youtube.com/watch?v=1" in chat
    Then Rookwood's message stays in chat
    When I turn off "Catch links written to get round this"
    And Rookwood says "example dot com" in chat
    Then Rookwood's message stays in chat

  @core @chat/site-pasted-as-a-link
  Scenario Outline: A site can be pasted as a whole link
    When I add "<typed>" to "Sites anyone can link to"
    Then "Sites anyone can link to" has "<listed>"

    Examples:
      | typed                                         | listed                     |
      | imgur.com                                     | imgur.com                  |
      | https://www.example.com/                      | example.com                |
      | https://www.Example.com/Just-This-Page/?utm=1 | example.com/just-this-page |

  @core @chat/swearing-levels
  Scenario Outline: How strict decides which swear words are caught, however they are spelled
    Given "Swearing" is on
    And "How strict about swearing" is set to '<level>'
    When Kettle_Kat says "<words>" in chat
    Then Kettle_Kat's message <does>

    Examples:
      | level                  | words                                | does          |
      | Strong words           | [a slur]                             | is deleted    |
      | Strong words           | [a word bleeped on television]       | is deleted    |
      | Strong words           | [a word you would not say at school] | stays in chat |
      | Strong and everyday    | [a word you would not say at school] | is deleted    |
      | Strong and everyday    | oh damn                              | stays in chat |
      | Everything, "damn" too | oh damn                              | is deleted    |
      | Everything, "damn" too | oh d4mn                              | is deleted    |
      | Everything, "damn" too | oh d.a.m.n                           | is deleted    |
      | Everything, "damn" too | oh daaaamn                           | is deleted    |

  @core @chat/never-catch-wins
  Scenario: A word I said is fine is neither caught nor covered
    Given my settings are:
      | setting                   | is                     |
      | How strict about swearing | Everything, "damn" too |
      | Swearing                  | on                     |
      | Cover swear words         | on                     |
    And on stream, "Chat" is showing
    When I add "damn" to "Never catch"
    And Kettle_Kat says "oh damn" in chat
    Then Kettle_Kat's message stays in chat
    And viewers see "oh damn"

  @core @chat/shouting-caught
  Scenario Outline: What counts as shouting, and as too many emotes
    Given my settings are:
      | setting                    | is                      |
      | Capitals                   | on                      |
      | How much of the message    | More than 70%           |
      | Leave short messages alone | Shorter than 12 letters |
      | Emote spam                 | on                      |
      | Most emotes in one message | 8                       |
    When Kettle_Kat says "<words>" in chat
    Then Kettle_Kat's message <does>

    Examples: Shouting
      | words                                    | does          |
      | THIS IS THE BEST STREAM                  | is deleted    |
      | AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA | is deleted    |
      | THIS IS GREAT today                      | stays in chat |
      | ALL OF IT                                | stays in chat |
      | hi @LOUDNAMEHERE                         | stays in chat |
      | これは とても 長い 話ですよね                         | stays in chat |

    Examples: Twitch's emotes and emoji count together
      | words                               | does          |
      | LUL LUL LUL LUL LUL LUL LUL LUL     | stays in chat |
      | LUL LUL LUL LUL LUL LUL LUL LUL LUL | is deleted    |
      | LUL LUL LUL LUL LUL 🎉 🎉 🎉 🎉       | is deleted    |

  @core @chat/first-filter-is-named
  Scenario: Nothing is caught until I turn a filter on, and what two would catch counts once
    Given I have just installed ShowSteward
    And I am signed in to Twitch as "comedymonkey"
    When Kettle_Kat says "THIS IS VERY LOUD INDEED imgur.com/a" in chat
    Then Kettle_Kat's message stays in chat
    When I turn on "Links"
    And I turn on "Capitals"
    And Kettle_Kat says "SEE THIS NOW EVERYBODY imgur.com/a" in chat
    Then Kettle_Kat's message is deleted
    And ShowSteward says "@Kettle_Kat, links aren't allowed here. Ask a mod first." in chat
    And 1 message has been caught this stream
    And Kettle_Kat isn't timed out

  @core @chat/what-it-says-for-each-filter
  Scenario Outline: Each filter has words of its own
    Given my settings are:
      | setting                   | is                     |
      | Swearing                  | on                     |
      | How strict about swearing | Everything, "damn" too |
      | Links                     | on                     |
      | Capitals                  | on                     |
      | Emote spam                | on                     |
    When Kettle_Kat says "<words>" in chat
    Then Kettle_Kat's message is deleted
    And ShowSteward says "<answer>" in chat

    Examples:
      | words                               | answer                                                   |
      | oh damn                             | @Kettle_Kat, please keep it family friendly.             |
      | imgur.com/a                         | @Kettle_Kat, links aren't allowed here. Ask a mod first. |
      | THIS IS THE BEST STREAM             | @Kettle_Kat, fewer capitals please.                      |
      | LUL LUL LUL LUL LUL LUL LUL LUL LUL | @Kettle_Kat, fewer emotes please.                        |
