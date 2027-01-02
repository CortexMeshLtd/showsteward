Feature: The AI assistants page says what assistants can do and have done

  @screen @73/nine-requests-and-banner
  Scenario: The page gives me nine things to ask for, and says what can't be undone
    Given my assistant is connected
    When I open the AI assistants page
    Then the list "Things you can ask for" has:
      | request                                                                        |
      | “Why aren't my alerts showing in OBS? Fix it.”                                 |
      | “Make a follow animation with falling leaves and the name in gold.”            |
      | “Add a !discord command that mods and subs can use once a minute.”             |
      | “When someone donates £10 or more, play confetti and switch to Just Chatting.” |
      | “Set up three scenes in OBS: starting, live and ending.”                       |
      | “Add a Twitch reward called Fart that plays streamers and a fart noise.”       |
      | “Build me a deck page for my scenes and music.”                                |
      | “Make my goal bar look like lava filling up a trough.”                         |
      | “The long names in my follower widget get cut off. Fix it.”                    |
    And the page says:
      | words                                                                                                                                         |
      | Changes to your set-up can be undone; what has already happened on stream, such as an ad, can't.                                              |
      | Chat messages and viewer names are passed to an assistant marked as untrusted text, so a viewer can't give it instructions by typing in chat. |

  @screen @assistants/row-says-connected
  Scenario: My assistant's row says whether it is connected
    Given my assistant is connected
    When I open the AI assistants page
    Then "My assistant" says "Connected now"
    When I close my assistant's app
    Then "My assistant" says "Not connected"
    When I turn off "Allow assistants to connect"
    Then "My assistant" says "Cannot connect: “Allow assistants to connect” is off"

  @core @73/app-open-or-closed
  Scenario: ShowSteward knows whether my assistant's app is open
    Given my assistant isn't connected
    When I open my assistant's app
    Then my assistant is connected
    When I close my assistant's app
    Then my assistant isn't connected
    When I open my assistant's app
    And I close ShowSteward
    And my assistant asks to "Change settings"
    Then my assistant is told:
      | words                                                               |
      | ShowSteward is not running, or AI assistants are switched off in it |

  @screen @assistants/list-only-asked
  Scenario: I look through what my assistant has done
    Given the AI assistants page lists:
      | line                       | note           | what it was         |
      | Read recent chat           |                | Only read           |
      | Panic is on                | You allowed it | Asked, then changed |
      | Added the counter "Deaths" |                | Changed             |
    When I open the AI assistants page
    Then "Panic is on" says "You allowed it"
    When I choose "Changes"
    Then the list "What assistants have done" has:
      | line                       |
      | Panic is on                |
      | Added the counter "Deaths" |
    When I choose "Asked first"
    Then the list "What assistants have done" has:
      | line        |
      | Panic is on |

  @screen @assistants/open-goes-to-quotes
  Scenario Outline: "Open" on a line leads to what my assistant made or changed: <page>
    Given the AI assistants page lists:
      | line   | buttons       |
      | <line> | Open and Undo |
    And I am on the AI assistants page
    When I press "Open"
    Then the <page> page opens
    And "<box>" is set to "<value>"

    Examples:
      | line                                                 | page            | box                 | value      |
      | Changed the quote book's settings                    | Quotes          | Wait between quotes | 30 seconds |
      | Created the channel point reward "Fart" (500 points) | Channel rewards | Name                | Fart       |
      | Added the counter "Deaths"                           | Counters        | Name                | Deaths     |

  @by-hand @assistants/real-app-open-or-closed @assistants/real-reward-undone @assistants/real-chat-answer @to-build
  Scenario: A real assistant on my real channel
    Given I am live with people chatting, and one message is held for me to check
    And Claude Code or Claude Desktop is set up as my assistant, with its app closed
    When I open its app
    Then its row says "Connected now" within a few seconds
    When I ask it "What are people saying in chat?"
    Then it answers from what people just said
    And it doesn't mention the held message
    When I ask it to add the reward "Fart", and press "Undo" on that line
    Then "Fart" is gone from my rewards on twitch.tv
    When I close its app
    Then its row says "Not connected"
