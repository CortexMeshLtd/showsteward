Feature: Every widget can have my own HTML

  @screen @looks/every-widget-starts-built-in @looks/values-of-each-widget
  Scenario Outline: Each widget's HTML starts as the built-in one, with made-up data and its own values
    Given my overlay is empty
    When I open the HTML of "<widget>" in "My Marquee"
    Then the editor has "the built-in HTML"
    And the preview is drawn with "the built-in HTML"
    And the preview shows "<made up>"
    When I open "Values"
    Then the values say:
      | value   | what it is   |
      | <value> | <what it is> |

    Examples:
      | widget            | made up                                                 | value          | what it is                                          |
      | Event list        | 5 made-up events, the newest mossy_owl: followed        | each="event"   | Repeats this piece of HTML for each event on show   |
      | Leaderboard       | 5 made-up viewers, alexplays at the top                 | each="viewer"  | Repeats this piece of HTML for each viewer on show  |
      | Top of the stream | tin_can_tom, 1,500 bits                                 | each="row"     | Repeats this piece of HTML for each row on show     |
      | Now playing       | a made-up track, Paperweight Waltz by Hold Music Heroes | {title}        | The track's name                                    |
      | Next stream       | Charity build night, Minecraft                          | {when}         | The day and time                                    |
      | Countdown         | counting down                                           | {time}         | The time left                                       |
      | Text              | Your words here                                         | {text}         | The words                                           |
      | End credits       | made-up names, rolling                                  | each="group"   | Repeats this piece of HTML for each group on show   |
      | Poll              | Where do we build next?, open                           | each="choice"  | Repeats this piece of HTML for each choice on show  |
      | Prediction        | Do we beat the wither first try?, open                  | each="outcome" | Repeats this piece of HTML for each outcome on show |
      | Hype train bar    | Level 3                                                 | {time}         | The time left, such as 3:42                         |
      | Chat highlight    | mossy_owl: this is the cosiest stream on the whole site | .mod           | On the widget for a moderator's message             |
      | Giveaway card     | Elden Ring key (Steam)                                  | {time}         | The time left to enter, then to claim, such as 1:12 |
      | Heist card        | alexplays, tin_can_tom and mossy_owl in the crew        | each="person"  | Repeats this piece of HTML for each person on show  |
      | Image             | a made-up picture                                       | {picture}      | The picture                                         |
      | Sounds            | #bonk, played by tin_can_tom                            | {video}        | The video                                           |
      | Wheel             | a made-up wheel with 6 choices, it landed on Hydrate    | each="slice"   | Repeats this piece of HTML for each slice on show   |
      | Wheel             | a made-up wheel with 6 choices, it landed on Hydrate    | --turn         | How far the wheel has turned                        |
      | Emote wall        | made-up emotes floating up                              | each="emote"   | Repeats this piece of HTML for each emote on show   |
      | Name tag          | tin_can_tom used !hype                                  | {name}         | Who it was                                          |
      | Instant replay    | a made-up replay, 0:12 of 0:20                          | {video}        | The clip                                            |
      | Sound alert       | tin_can_tom played #airhorn                             | {line}         | The whole line, as you worded it for the sound      |
      | Counter           | Deaths, 12                                              | {amount}       | Its number                                          |
      | Latest follower   | mossy_owl                                               | {name}         | Who followed last                                   |
      | Latest donation   | DeeDeeBricks, £5.00                                     | {amount}       | How much, written as money                          |

  @screen @86/information-widget-looks @86/cards-own-look @86/live-widgets-own-look
  Scenario Outline: Try everything a widget can show, without touching my stream
    Given the HTML of "<widget>" is open in the theme "My Marquee"
    When I press "<button>"
    Then the preview shows "<what>"
    And viewers hear nothing
    And nothing is saved

    Examples: Those that tell of my stream
      | widget            | button                 | what                                          |
      | Counter           | One more               | Deaths, 13                                    |
      | Counter           | A very big number      | Deaths, 1,234,567                             |
      | Latest follower   | A follow               | new_neighbour                                 |
      | Latest follower   | Nobody yet             | nothing, until somebody has followed          |
      | Latest donation   | A donation             | mossy_owl, £20.00                             |
      | Latest donation   | Nobody yet             | nothing, until somebody has donated           |
      | Event list        | An event               | the newest Rookwood: 7 months                 |
      | Event list        | A donation             | the newest Oakley: £10.00                     |
      | Leaderboard       | Someone moves up       | Rookwood at the top                           |
      | Leaderboard       | Nobody yet             | what it says before anybody has points        |
      | Top of the stream | Someone takes the lead | mossy_owl, 1,800 bits                         |
      | Top of the stream | Nobody yet             | Be the first                                  |
      | Now playing       | Another track          | a made-up track, Tidewater by Northern Arcade |
      | Now playing       | It tucks away          | the card on its way off                       |
      | Next stream       | Another stream         | Sunday tidy-up, Stardew Valley                |
      | Next stream       | On holiday             | On holiday until the day I am back            |
      | Countdown         | 10 seconds left        | 00:10                                         |
      | Countdown         | Time is up             | what it says at zero                          |
      | Text              | The words change       | Back in five minutes                          |
      | End credits       | From the top           | the credits from their start                  |
      | End credits       | The last card          | the last card                                 |
      | End credits       | A lot of names         | a lot of names rolling up                     |

    Examples: Every stage of a card
      | widget         | button             | what                                           |
      | Poll           | More votes         | the answers with more votes                    |
      | Poll           | Voting ends        | Where do we build next?, Final result          |
      | Poll           | Five long answers  | five long answers                              |
      | Prediction     | More points        | more points on it                              |
      | Prediction     | It locks           | Do we beat the wither first try?, Locked       |
      | Prediction     | The result         | Yes, first try has won                         |
      | Prediction     | It is cancelled    | that it was cancelled                          |
      | Hype train bar | A cheer            | the bar fuller                                 |
      | Hype train bar | A new level        | the train at level 4                           |
      | Hype train bar | Golden Kappa Train | Golden Kappa Train                             |
      | Hype train bar | Shared with others | that it is shared with other channels          |
      | Chat highlight | Another message    | DeeDeeBricks: are we doing the nether tonight? |
      | Chat highlight | A mod's message    | PixelWarden: the plan is in the pinned message |
      | Giveaway card  | Somebody enters    | 215 entries, one more than before              |
      | Giveaway card  | Last call          | the last call to enter                         |
      | Giveaway card  | The draw           | the names going by                             |
      | Giveaway card  | Names on the Wheel | that the names are on the wheel                |
      | Giveaway card  | The winner accepts | that mossy_owl has claimed                     |
      | Heist card     | Somebody joins     | Rookwood in the crew                           |
      | Heist card     | Last call          | the last call to join                          |
      | Heist card     | The result         | 3 got away, with 3,000 Coins                   |
      | Heist card     | Nobody gets away   | that nobody got away                           |

    Examples: Those that move, or hold a picture or a video
      | widget         | button           | what                                                                           |
      | Image          | A lot of words   | The prize of the night, for whoever finds the village first, under the picture |
      | Sounds         | Another sound    | #airhorn, played by mossy_owl                                                  |
      | Sound alert    | Another sound    | mossy_owl played #bonk                                                         |
      | Wheel          | Spin it          | it turning, then landed on Nether trip                                         |
      | Wheel          | A lot of choices | a made-up wheel with 24 choices                                                |
      | Emote wall     | A combo          | and a combo, ×3                                                                |
      | Name tag       | Another one      | Rookwood redeemed Hydrate!                                                     |
      | Instant replay | It comes in      | the replay coming in                                                           |

  @screen @looks/try-it-and-back
  Scenario Outline: What a button puts on a widget, the next one takes off again
    Given the HTML of "<widget>" is open in the theme "My Marquee"
    When I press "<button>"
    Then the preview shows "<what>"
    When I press "<then>"
    Then the preview shows "<after>"
    And nothing is saved

    Examples:
      | widget     | button         | what                                                                           | then         | after             |
      | Image      | A lot of words | The prize of the night, for whoever finds the village first, under the picture | No words     | the picture alone |
      | Emote wall | A combo        | and a combo, ×3                                                                | A combo goes | the combo gone    |

  @core @real-overlay @86/wheel-own-look
  Scenario: The wheel's choices turn in any shape my HTML gives them, and stop on the one it lands on
    Given the theme "My Marquee" is on stream
    And in the theme "My Marquee", "Wheel" is drawn with "bars instead of slices"
    And I have the wheel "What next", with:
      | what    | is               |
      | Choices | Hydrate, Stretch |
    When the wheel "What next" is spun, to land on "Hydrate"
    Then on stream, "Wheel" has "bars going round"
    When the wheel stops
    Then on stream, "Wheel" has "the bar Hydrate, stopped"
    And Activity says "Hydrate"

  @screen @real-overlay @looks/long-words-fit
  Scenario Outline: Long words fit a widget's card
    Given the HTML of "<widget>" is open in the theme "My Marquee"
    When I press "<button>"
    Then the preview shows "<what>"
    And nothing is cut off

    Examples:
      | widget         | button              | what                                                                         |
      | Event list     | A very long name    | the_one_who_builds_in_the_rain_99 inside its card                            |
      | Leaderboard    | A very long name    | the_one_who_builds_in_the_rain_99 inside its card                            |
      | Now playing    | A very long title   | a very long title, scrolling to its end once, then shortened                 |
      | Next stream    | A very long title   | a very long title, on two lines at most                                      |
      | Countdown      | A very long label   | Back when the kettle has boiled and the cat has been let in, inside its card |
      | Prediction     | Ten long answers    | ten long answers, drawn smaller                                              |
      | Chat highlight | A very long message | a long message, drawn smaller with every line whole                          |
      | Giveaway card  | A very long prize   | a very long prize, on two lines at most                                      |
      | Sounds         | A very long name    | the_one_who_builds_in_the_rain_99 inside its card                            |
      | Sound alert    | A very long name    | the_one_who_builds_in_the_rain_99 inside its card                            |
      | Wheel          | Very long choices   | very long choices, each inside its own slice                                 |
      | Name tag       | A very long name    | the_one_who_builds_in_the_rain_99 inside its card                            |

  @screen @real-overlay @looks/a-lot-of-words-in-a-text
  Scenario: A lot of words in a text
    Given the HTML of "Text" is open in the theme "My Marquee"
    When I press "A lot of words"
    Then the preview shows "a lot of words, drawn smaller with every line whole"
    And nothing is cut off

  @screen @looks/cards-go-and-come-back
  Scenario Outline: "It goes and comes back" plays the way out, then the way in
    Given the HTML of "<widget>" is open in the theme "My Marquee"
    When I press "It goes and comes back"
    Then the preview shows "<it goes>"
    And the preview shows "<it comes>"

    Examples:
      | widget         | it goes                      | it comes                         |
      | Poll           | it going the way my CSS says | it coming in the way my CSS says |
      | Prediction     | it going the way my CSS says | it coming in the way my CSS says |
      | Hype train bar | it going the way my CSS says | it coming in the way my CSS says |
      | Chat highlight | it going the way my CSS says | it coming in the way my CSS says |
      | Giveaway card  | it going the way my CSS says | it coming in the way my CSS says |
      | Heist card     | it going the way my CSS says | it coming in the way my CSS says |
      | Sound alert    | nothing, until it comes back | it again                         |
      | Sounds         | nothing, until it comes back | it again                         |
      | Name tag       | nothing, until it comes back | it again                         |

  @screen @looks/wheel-and-replay-come-back
  Scenario Outline: A wheel and a replay come back the way my CSS says, too
    Given the HTML of "<widget>" is open in the theme "My Marquee"
    When I press "It goes and comes back"
    Then the preview shows "it going the way my CSS says"
    And the preview shows "it coming in the way my CSS says"

    Examples:
      | widget         |
      | Wheel          |
      | Instant replay |

  @screen @86/live-widgets-own-pages @looks/previews-say-made-up
  Scenario Outline: A widget's settings show my HTML, and never my viewers
    Given the theme "My Marquee" is on stream
    And my theme "My Marquee" has my own HTML for "<widget>"
    And on stream, "<widget>" says "<real>"
    When I open the settings of the widget "<widget>"
    Then "How it looks" says "From your theme, My Marquee, which has its own HTML for <many>."
    When I press "Look closer"
    Then the preview is drawn with "my own HTML"
    And the preview doesn't show "<real>"
    And the page says "<note>"

    Examples:
      | widget         | real                | many                | note                                                      |
      | Event list     | Kettle_Kat followed | event lists         | what your viewers do is never sent to this preview        |
      | Now playing    | Harbour Lights      | now playing widgets | A made-up track.                                          |
      | Poll           | Which map?          | polls               | your real ones are never sent to this preview             |
      | Prediction     | Do we win?          | predictions         | your real ones are never sent to this preview             |
      | Hype train bar | way to level 2      | hype train bars     | This train is made up.                                    |
      | Chat highlight | Kettle_Kat hello    | chat highlights     | what your viewers say is never sent to this preview       |
      | Giveaway card  | A key               | giveaway cards      | a real one, and who won it, is never sent to this preview |
      | Wheel          | Kettle_Kat          | wheels              | This wheel is made up.                                    |
      | Chat           | Kettle_Kat: hello   | chat boxes          | your real chat is never sent to this preview              |

  @screen @looks/previews-of-pictures-and-names
  Scenario Outline: The settings of the rest show my HTML, and never my viewers or their balances
    Given the theme "My Marquee" is on stream
    And my theme "My Marquee" has my own HTML for "<widget>"
    And on stream, "<widget>" says "<real>"
    When I open the settings of the widget "<widget>"
    Then "How it looks" says "From your theme, My Marquee, which has its own HTML for <many>."
    When I press "Look closer"
    Then the preview is drawn with "my own HTML"
    And the preview doesn't show "<real>"
    And the page says "<note>"

    Examples:
      | widget      | real              | many           | note                                              |
      | End credits | SubSam            | end credits    | your viewers' are never sent to this preview      |
      | Sounds      | #goat, Kettle_Kat | Sounds widgets | The sound and who played it are made up           |
      | Emote wall  | creepHug          | emote walls    | These emotes are made up.                         |
      | Leaderboard | Kettle_Kat 9      | leaderboards   | your real balances are never sent to this preview |
      | Heist card  | Kettle_Kat        | heist cards    | a real one is never sent to this preview          |

  @screen @looks/no-picture-chosen-yet
  Scenario: The settings of an image with no picture yet show my HTML with a made-up one
    Given the theme "My Marquee" is on stream
    And my theme "My Marquee" has my own HTML for "Image"
    And I have the widget "Image", with:
      | what    | is   |
      | Picture | none |
    When I open the settings of the widget "Image"
    Then "How it looks" says "From your theme, My Marquee, which has its own HTML for images."
    When I press "Look closer"
    Then the preview is drawn with "my own HTML"
    And the page says "No picture is chosen yet, so nothing shows on stream. This is a made-up one."
    And on stream, "Image" isn't showing

  @screen @86/cards-own-pages @looks/settings-my-html-leaves-out
  Scenario Outline: A widget's settings say which one my HTML leaves out, and only that one
    Given the theme "My Marquee" is on stream
    And my theme "My Marquee" has my own HTML for "<widget>"
    And the HTML of "<widget>" in "My Marquee" leaves out "<what>"
    When I open the settings of the widget "<widget>"
    Then only "<setting>" says "Your HTML doesn't use this one"

    Examples:
      | widget            | what                 | setting                  |
      | Event list        | the amounts          | Show amounts             |
      | Leaderboard       | its title            | Title                    |
      | Top of the stream | the names            | Before anyone            |
      | Now playing       | the size of its text | Text size                |
      | Next stream       | the size of its text | Text size                |
      | Countdown         | the time             | At zero, show            |
      | Text              | the card             | On a card                |
      | End credits       | the first line       | First line               |
      | Chat              | the colour of names  | Name colours             |
      | Poll              | its label            | Label above the question |
      | Poll              | the shares           | Show each choice's share |
      | Poll              | the time             | Show the time left       |
      | Poll              | the total            | Show the total votes     |
      | Poll              | the size of its text | Text size                |
