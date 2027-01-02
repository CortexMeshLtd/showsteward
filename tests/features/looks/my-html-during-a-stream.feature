Feature: Widgets in my own HTML behave on stream as the built-in ones do

  Background:
    Given the theme "My Marquee" is on stream
    And my theme "My Marquee" has my own HTML for "every widget"

  @screen @looks/new-lines-leave-others-still
  Scenario: What my viewers do goes into my HTML, and only what is new moves
    Given on stream, "Event list" says "Rookwood followed"
    And on stream, "Leaderboard" has:
      | place | name       | amount |
      | 1     | Kettle_Kat | 60     |
      | 2     | Rookwood   | 50     |
    When Rookwood has 70 Coins
    Then on stream, "Leaderboard" has:
      | place | name       | amount |
      | 1     | Rookwood   | 70     |
      | 2     | Kettle_Kat | 60     |
    And on stream, only "Rookwood" moves in "Leaderboard"
    And on stream, "Rookwood" lights up in "Leaderboard"
    When Kettle_Kat follows me
    Then on stream, "Event list" says "Kettle_Kat followed"
    And on stream, only "Kettle_Kat followed" moves in "Event list"
    When Kettle_Kat cheers 100 bits
    Then on stream, "Top of the stream" says "Kettle_Kat, 100 bits"
    When Kettle_Kat says "hello" in chat
    Then on stream, "Chat" says "hello"
    And on stream, only "hello" moves in "Chat"

  @screen @looks/real-data-in-my-html
  Scenario Outline: On stream my HTML has the real thing in it
    When "<widget>" comes on stream with "<what>"
    Then on stream, "<widget>" is drawn with "my own HTML"
    And on stream, "<widget>" says "<words>"

    Examples:
      | widget         | what                               | words                                    |
      | Text           | Back in five minutes               | Back in five minutes                     |
      | Poll           | Which map?, The desert, The castle | Which map? The desert: 0% The castle: 0% |
      | Prediction     | Do we win?, Yes, No                | Do we win? Yes: 0% No: 0%                |
      | Hype train bar | level 1                            | Level 1                                  |
      | Chat highlight | Kettle_Kat: hello                  | Kettle_Kat hello                         |
      | Giveaway card  | A key, Type !join in chat          | A key Type !join                         |

  @screen @looks/real-schedule-and-credits
  Scenario Outline: My schedule, my end credits and a heist have the real thing in my HTML, too
    When "<widget>" comes on stream with "<what>"
    Then on stream, "<widget>" is drawn with "my own HTML"
    And on stream, "<widget>" says "<words>"

    Examples:
      | widget      | what                               | words                            |
      | Next stream | Tomorrow, 19:00, Building a castle | Tomorrow 19:00 Building a castle |
      | End credits | Kettle_Kat, Rookwood               | Kettle_Kat                       |
      | Heist card  | Kettle_Kat in the crew             | Kettle_Kat                       |

  @screen @real-overlay @looks/track-cover-in-my-html
  Scenario Outline: The now playing card shows a track's cover, or none
    Given I have the song "Tidewater", with:
      | what   | is              |
      | Artist | Northern Arcade |
      | Cover  | <cover>         |
    And in the theme "My Marquee", "Now playing" is drawn with "a cover, and a way out"
    When I play "Tidewater"
    Then on stream, "Now playing" says "Tidewater, Northern Arcade"
    And on stream, "Now playing" has "<picture>"

    Examples:
      | cover         | picture           |
      | is there      | the cover         |
      | is missing    | no broken picture |
      | never arrives | no broken picture |

  @core @looks/now-playing-tucks-away-my-way
  Scenario: The now playing card tucks away on time, the way my CSS says
    Given in the theme "My Marquee", "Now playing" is drawn with "a cover, and a way out"
    And "For how long" is set to "10 seconds"
    When I play "Tidewater"
    Then on stream, "Now playing" says "Tidewater"
    When 10 seconds pass
    Then on stream, "Now playing" moves the way my CSS says
    When 1 second passes
    Then on stream, "Now playing" isn't showing

  @screen @looks/countdown-in-my-html
  Scenario: A countdown in my HTML ticks every second and ends on time
    Given I have the countdown "Back in", with:
      | what          | is  |
      | At zero, show | Now |
    When I start the countdown "Back in" for "1 minute"
    Then on stream, "Back in" says "01:00"
    When 1 second passes
    Then on stream, "Back in" says "00:59"
    When 58 seconds pass
    Then on stream, "Back in" says "00:01"
    When 1 second passes
    Then on stream, "Back in" says "Now"

  @screen @looks/credits-in-my-html
  Scenario Outline: End credits in my HTML roll as their page says
    Given "How fast" is set to "1 minute"
    And "Go round again" is <again>
    When "End credits" comes on stream with "Kettle_Kat, Rookwood"
    And 60 seconds pass
    Then on stream, "End credits" has "the last card"
    When 9 seconds pass
    Then on stream, "End credits" has "the last card"
    When 1 second passes
    Then on stream, "End credits" has "<then>"

    Examples:
      | again | then           |
      | off   | the last card  |
      | on    | the first line |

  @screen @looks/winner-kept-secret
  Scenario: My HTML can't give a winner away before the draw or the wheel has stopped
    Given 6 people are in the giveaway "A key"
    And the next draw is won by Rookwood
    And I have the wheel "What next", with:
      | what    | is               |
      | Choices | Hydrate, Stretch |
    When the draw starts
    Then my HTML for "Giveaway card" isn't told "who won"
    And my HTML for "Giveaway card" isn't told "the names still to go by"
    When the draw stops
    Then on stream, "Giveaway card" says "Rookwood"
    When the wheel "What next" is spun, to land on "Hydrate"
    Then my HTML for "Wheel" isn't told "what it lands on"
    When the wheel stops
    Then on stream, "Wheel" says "Hydrate"

  @screen @looks/draw-on-the-wheel-in-my-html
  Scenario: The giveaway card steps aside when the names are on the wheel
    Given 6 people are in the giveaway "A key"
    And "Names on the wheel" is chosen
    When the draw starts
    Then on stream, "Giveaway card" says "A key"
    And on stream, "Wheel" is showing
    And my HTML for "Giveaway card" isn't told "any name"

  @screen @looks/built-in-card-takes-over-a-draw
  Scenario: Going back to the built-in card in the middle of a draw
    Given 6 people are in the giveaway "A key"
    When the draw starts
    And I change the HTML of "Giveaway card" in "My Marquee" to "the built-in HTML"
    And I save the theme "My Marquee"
    Then on stream, "Giveaway card" is drawn with "the built-in HTML"
    And the same draw carries on from where it was
    And viewers never see two giveaway cards, or none

  @screen @real-overlay @86/pictures-own-look
  Scenario: Pictures, emotes and name tags go where my HTML puts them
    Given in the theme "My Marquee", "Emote wall" is drawn with "emotes that rise"
    And I have the widget "Image", with:
      | what    | is          |
      | Picture | Village.png |
    And I have the widget "Emote wall", with:
      | what      | is |
      | Emoji too | on |
    And I have the command "!hype", with:
      | what  | is         |
      | Plays | Hype burst |
    When my overlay opens in OBS
    Then on stream, "Image" has "Village.png where my HTML puts it"
    When Kettle_Kat says "🎉" in chat
    Then on stream, "Emote wall" has "🎉"
    And on stream, "Emote wall" moves the way my CSS says
    When Kettle_Kat says "!hype" in chat
    Then on stream, "Name tag" says "Kettle_Kat used !hype"

  @core @looks/first-name-tag-in-my-html
  Scenario: The first name tag after my overlay opens is in my HTML already
    Given I have the command "!hype", with:
      | what  | is         |
      | Plays | Hype burst |
    When my overlay opens in OBS
    And Kettle_Kat says "!hype" in chat
    Then on stream, "Name tag" is drawn with "my own HTML"

  @screen @real-overlay @looks/emote-without-its-picture
  Scenario: An emote whose picture never comes floats up as its name
    Given the picture of the emote "Kappa" "never arrives"
    When Kettle_Kat says "Kappa" in chat
    Then on stream, "Emote wall" has "the word Kappa"

  @screen @looks/videos-in-my-html
  Scenario: A video plays once inside my HTML, as loud as it was
    Given in the theme "My Marquee", "Sounds" is drawn with "a video tilted and rounded"
    And in the theme "My Marquee", "Instant replay" is drawn with "a video tilted and rounded"
    And I have these sounds:
      | name  | file              | volume |
      | #bonk | bonk.mp4, a video | 80%    |
    And OBS's replay buffer is on
    And I have the rule "Replay that", with:
      | what | is                                        |
      | Step | Save a replay and play it, with its sound |
    And "Effect sounds" is set to "60"
    When Kettle_Kat plays the sound "#bonk"
    Then on stream, "Sounds" has "the video, tilted and rounded"
    And viewers can hear "#bonk" at 80
    And the video "#bonk" plays 1 time
    When the sound "#bonk" ends
    And the rule "Replay that" runs
    Then on stream, "Instant replay" has "the video, tilted and rounded"
    And viewers can hear "the replay" at 60
    And the video "the replay" plays 1 time

  @screen @looks/panic-hides-my-html
  Scenario: The panic button takes my HTML off at once
    Given I have these sounds:
      | name  | file              | volume |
      | #bonk | bonk.mp4, a video | 80%    |
    When Kettle_Kat plays the sound "#bonk"
    Then viewers can hear "#bonk" at 80
    And on stream, "Sounds" is showing
    When I set off panic
    Then viewers hear nothing
    And on stream, "Sounds" isn't showing
    And nothing shows on stream
    When I undo panic
    Then on stream, "Goal bar" is drawn with "my own HTML"

  @screen @looks/goal-with-nothing-to-fill
  Scenario: A goal bar that follows a campaign with no goal shows the built-in one
    Given I follow "Build for SpecialEffect" on Tiltify
    And "Build for SpecialEffect" is at "£352.50 with no goal"
    And "Which campaign" is set to "Tiltify"
    When my overlay opens in OBS
    Then on stream, "Goal bar" is drawn with "the built-in HTML"

  @core @looks/test-poll-in-my-html
  Scenario: A test poll shows in my own HTML
    When I press "Test in OBS" on "Poll"
    Then on stream, "Poll" is showing
    And on stream, "Poll" is drawn with "my own HTML"
    And nothing is sent to Twitch

  @screen @looks/effects-stand-in-for-the-alerts-own
  Scenario: Confetti and sounds my HTML asks for play when it says, in place of the alert's own
    Given the cheer alert has:
      | what  | is                   |
      | Sound | Coins falling        |
      | Sizes | 100 or more, 1 to 99 |
    And in the theme "My Marquee", "Alerts" is drawn with "hearts after 1 second and the sound Fanfare after half a second"
    When Kettle_Kat cheers 100 bits
    Then viewers hear nothing
    When 0.5 seconds pass
    Then viewers can hear "Fanfare"
    And on stream, "hearts" isn't showing
    When 0.5 seconds pass
    Then on stream, "hearts" is showing
    And on stream, "confetti" isn't showing
    And viewers can't hear "Coins falling"
    When I change the HTML of "Alerts" in "My Marquee" to "a card with no effects"
    And I save the theme "My Marquee"
    And Kettle_Kat's cheer alert finishes
    And 2 seconds pass
    And SubSam cheers 100 bits
    Then on stream, "confetti" is showing
    And viewers can hear "Coins falling"

  @by-hand @to-build @86/information-looks-live @86/new-class-on-follow @86/real-giveaway-own-look @86/videos-own-look @86/sound-alert-live
  Scenario: A whole real stream in my own HTML
    Given I am live with music playing, my own HTML for every widget, and a movement of its own for a new follower
    When viewers follow, chat and pass each other in points
    Then each widget moves the way my CSS says and is easy to watch, and the new follower's name comes in with my own movement for a second
    And a track's cover, the countdown and the end credits all show as they should
    When I draw a winner from a giveaway viewers have entered
    Then OBS shows the names go by in my HTML, stops on the winner and says how to claim
    When I play a video sound and then save a replay, with a shape cut out of the video
    Then each plays smoothly in OBS inside that shape, at the volume it had before
    When viewers play several sounds quickly one after another
    Then I can read who played each one, in its turn, and no sound waits for its alert

  @by-hand @to-build @86/alert-own-effects
  Scenario: My own confetti and sound play in OBS
    Given my HTML for alerts asks for confetti from the top and one of ShowSteward's sounds
    When I test that alert
    Then I see my confetti fall in OBS and hear my sound
    And the alert's own confetti and sound don't play
