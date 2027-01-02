Feature: Commands answer in chat

  @core @7/new-command-replies
  Scenario: From a new command to one I switch off
    Given I have the command "!hug", with:
      | what          | is            |
      | Reply in chat | A hug, {user} |
    When I make the command "!hello", with:
      | what          | is        |
      | Reply in chat | Hi {user} |
    And NewHere says "!hello" in chat
    Then ShowSteward says "Hi NewHere" in chat
    When I turn off the command "!hello"
    And 10 seconds pass
    And these people chat:
      | who        | says   |
      | Kettle_Kat | !hello |
      | Rookwood   | !hug   |
    Then ShowSteward answers only Rookwood

  @core @7/off-and-deleted @7/commands-lists-yours
  Scenario: Viewers ask for my commands
    Given I have these commands:
      | name   | switched |
      | !hello | on       |
      | !hug   | on       |
      | !old   | off      |
    When Kettle_Kat says "!commands" in chat
    Then ShowSteward says "Commands: !hello !hug" in chat
    When I delete the command "!hug"
    And ModMina says "!commands" in chat
    Then ShowSteward says "Commands: !hello" in chat

  @core @commands/too-many-to-list
  Scenario: I have more commands than a reply can hold
    Given I have 180 commands with long names
    When Kettle_Kat says "!commands" in chat
    Then ShowSteward lists as many of my commands as fit, and says how many more there are

  @core @7/command-from-own-chat-box @7/reply-with-own-trigger
  Scenario: I can always use my own command without waiting, and its reply doesn't set it off again
    Given I have the command "!discord", with:
      | what           | is                                 |
      | Reply in chat  | !discord is how you find my server |
      | Who can use it | Subs                               |
      | Cooldown       | 10                                 |
    When I say "!discord" in chat
    Then ShowSteward has said "!discord is how you find my server" in chat 1 time
    When I say "!discord" in chat
    Then ShowSteward has said "!discord is how you find my server" in chat 2 times

  @core @commands/word-comes-first
  Scenario Outline: Only the command's own word at the start of a message counts
    Given I have the command "!discord", with:
      | what          | is      |
      | Also works as | !dc     |
      | Reply in chat | Come in |
    When Kettle_Kat says "<message>" in chat
    Then ShowSteward answers <how often> times

    Examples:
      | message              | how often |
      | !discord             | 1         |
      | !DISCORD             | 1         |
      | !discord please      | 1         |
      | !dc                  | 1         |
      | !discordia           | 0         |
      | what is the !discord | 0         |

  @core @commands/fills-in-what-they-typed
  Scenario Outline: What a reply can have in it
    Given I have the command "!hug", with:
      | what          | is      |
      | Reply in chat | <reply> |
    And the counter "Deaths" is at 12
    And my category is "Minecraft"
    And I have been live for 83 minutes
    When Kettle_Kat says "<message>" in chat
    Then ShowSteward says "<answer>" in chat

    Examples:
      | reply                    | message         | answer                     |
      | {user} hugs {input}      | !hug Rookwood   | Kettle_Kat hugs Rookwood   |
      | {user} hugs {input}      | !hug every body | Kettle_Kat hugs every body |
      | {game}, {uptime}         | !hug            | Minecraft, 1h 23m          |
      | Deaths: {counter_deaths} | !hug            | Deaths: 12                 |
      | Hi {viewer}              | !hug            | Hi {viewer}                |
      | {1}, says {login}   | !hug Bob and Al | Bob, says kettle_kat       |
      | Hug {1}{args}!      | !hug            | Hug !                      |
      | Hug number {count}  | !hug            | Hug number 1               |

  @core @commands/only-while-live
  Scenario: A command for while I'm live, and what it says when I'm not
    Given I am not live
    And my category is "Minecraft"
    And I have these commands:
      | name   | replies          | Only while I'm live | cooldown |
      | !hello | Hi               | on                  | 0        |
      | !now   | {game}, {uptime} | off                 | 0        |
    When Kettle_Kat says "!hello" in chat
    And Kettle_Kat says "!now" in chat
    Then ShowSteward answers 1 time
    And ShowSteward says "Minecraft, offline" in chat
    When my stream starts
    And Kettle_Kat says "!hello" in chat
    Then ShowSteward says "Hi" in chat

  @core @commands/viewer-cannot-run-twitch-commands
  Scenario Outline: A viewer can't make ShowSteward run a Twitch command
    Given I have the command "!echo", with:
      | what          | is      |
      | Reply in chat | {input} |
      | Cooldown      | 0       |
    When Kettle_Kat says "!echo <words>" in chat
    And Kettle_Kat says "!echo hello" in chat
    Then ShowSteward answers 1 time
    And ShowSteward says "hello" in chat
    And Rookwood isn't banned

    Examples:
      | words         |
      | /ban Rookwood |
      | .ban Rookwood |

  @core @commands/read-aloud-needs-words
  Scenario: Asking for words to be read aloud without giving any starts no cooldown
    Given I have the command "!tts", with:
      | what       | is              |
      | Read aloud | What they typed |
      | Cooldown   | 60              |
    And my overlay is open in OBS
    When Kettle_Kat says "!tts" in chat
    And Kettle_Kat says "!tts hello chat" in chat
    Then viewers can hear "hello chat" read aloud
